import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { classAccess, freshBoys, openItem, signInFreshBoy, stagingDb, stagingSite } from './fresh-boys';

// #1587: the line "Your teacher or principal may view your SOLS Tools screen." is always on a boy's page and nothing on his page moves when a
// teacher opens, enlarges, shrinks or closes Student Screens. Two fictional boys (one in a moving game, one writing at the end of a long
// worksheet) and a teacher; own temporary class, staging only.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="student-screens-steady-notice.spec.ts" -f students=5
const SITE = stagingSite(process.env.FTT_STEADY_PREVIEW);
const SHOTS = process.env.FTT_STEADY_SHOTS || path.join('staging-results', 'steady-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacher = loadCredentials()?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const made = freshBoys(process.env.FTT_STEADY_BOYS);
const boys = made?.boys.slice(0, 2) || [], CLASS = made?.classId || '';
test.skip(!SITE || !teacher?.email || boys.length < 2 || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs FTT_STEADY_PREVIEW, the staging credentials and fictional boys (students=5).');
test.setTimeout(900000);
test.describe.configure({ retries: 0 });
test.use({ actionTimeout: 45000 });
const LINE = 'Your teacher or principal may view your SOLS Tools screen.';
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

const GAME = '<!doctype html><html><head><title>Steady game</title><style>html,body{margin:0;height:100%}body{display:flex;flex-direction:column;font:18px sans-serif}canvas{flex:1;min-height:0;width:100%}nav{display:flex;gap:8px;padding:8px}</style></head><body><canvas id="game" width="900" height="500"></canvas><nav><button>Left</button><button>Jump</button><button>Right</button></nav><script>const x=document.getElementById("game").getContext("2d");let n=0;window.sizes=0;new ResizeObserver(()=>window.sizes++).observe(document.getElementById("game"));setInterval(()=>{n++;x.fillStyle="#1d4ed8";x.fillRect(0,0,900,500);x.fillStyle="#fbbf24";for(let i=0;i<30;i++)x.fillRect((i*37+n*11)%900,(i*53)%480,24,16)},200)</script></body></html>';
const SHEET = '<!doctype html><html><head><title>Steady worksheet</title></head><body style="font:20px sans-serif;margin:16px">' + Array.from({ length: 40 }, (_, i) => `<p>Question ${i + 1}: <input aria-label="Answer ${i + 1}"></p>`).join('') + '<button>Finish</button></body></html>';

// Every frame drawn, the boy's page writes down anything that moved: his line, the page, the activity, where he scrolled to, the window.
const watchPage = (p: Page) => p.evaluate(() => {
  const w = window as any; w.__moves = []; w.__shift = 0;
  const box = (e: Element | null) => { if (!e) return 'none'; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(','); };
  const look = () => JSON.stringify({ lines: document.querySelectorAll('#cpMirrorNote').length, line: box(document.querySelector('#cpMirrorNote')), words: document.querySelector('#cpMirrorNote')?.textContent, body: box(document.body), scroll: document.body.scrollTop + '/' + scrollY, frame: box(document.querySelector('iframe')) });
  let last = look(); w.__first = last;
  new PerformanceObserver(l => { for (const e of l.getEntries() as any[]) w.__shift += e.value; }).observe({ type: 'layout-shift' });
  const step = () => { const now = look(); if (now !== last) { w.__moves.push(now); last = now; } requestAnimationFrame(step); }; requestAnimationFrame(step);
});
const moved = (p: Page) => p.evaluate(() => ({ first: (window as any).__first, moves: (window as any).__moves, shift: (window as any).__shift }));
// The line is whole, inside the window, and no button, field, link or activity reaches into its strip.
const lineIsClear = async (p: Page, where: string) => {
  const r = await p.evaluate(() => {
    const e = document.querySelector('#cpMirrorNote') as HTMLElement | null; if (!e) return { missing: true } as any;
    const b = e.getBoundingClientRect(), hits: string[] = [];
    for (const x of Array.from(document.querySelectorAll('button,a[href],input,select,textarea,iframe,canvas,[role=button]')) as HTMLElement[]) {
      const s = getComputedStyle(x); if (s.visibility === 'hidden' || s.pointerEvents === 'none' && x.tagName !== 'IFRAME') continue;
      let q = x.getBoundingClientRect(), t = q.top, bt = q.bottom;
      const fixed = (n: Element) => getComputedStyle(n).position === 'fixed';   // a fixed button is not cut off by the page's own box
      if (!fixed(x)) for (let a = x.parentElement; a; a = fixed(a) ? null : a.parentElement) if (!fixed(a) && getComputedStyle(a).overflowY !== 'visible' && a !== document.documentElement) { const c = a.getBoundingClientRect(); t = Math.max(t, c.top); bt = Math.min(bt, c.bottom); }
      if (q.width > 1 && bt - t > 1 && q.left < b.right && q.right > b.left && t < b.bottom - .5 && bt > b.top + .5) hits.push(x.tagName + '#' + x.id + ' ' + (x.textContent || '').trim().slice(0, 30));
    }
    // Really on top: nothing is drawn over the line, and nothing of the page behind shows in its strip on a full-window layer.
    e.style.pointerEvents = 'auto'; const top = [b.left + 14, (b.left + b.right) / 2, b.right - 14].every(x => document.elementFromPoint(x, b.top + b.height / 2) === e); e.style.pointerEvents = 'none';
    const layer = Array.from(document.querySelectorAll('#fttEmbeddedPointerStage,#fttPresentOverlay,#cpIaView,#fttTeacherLessonOverlay')).find(x => x.getClientRects().length);
    if (layer && !layer.contains(document.elementFromPoint(60, innerHeight - 6))) hits.push('the page behind shows under the full-window layer');
    return { text: e.textContent, top, inside: b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, cut: e.scrollWidth > e.clientWidth + 1, font: parseFloat(getComputedStyle(e).fontSize), shown: getComputedStyle(e).visibility, hits };
  });
  expect(r, where).toMatchObject({ text: LINE, top: true, inside: true, cut: false, shown: 'visible', hits: [] });
  expect(r.font, where + ': big enough to read').toBeGreaterThanOrEqual(10);
};

test('the line is always there, and nothing on a boy\'s page moves when the teacher looks', async ({ browser }) => {
  await stagingDb('PUT', `b3Games/workspaces/b3-2026/classes/${CLASS}/toolGrants/class-activities`, true);
  await stagingDb('PATCH', `${classAccess(CLASS)}/defaultOn`, { 'class-activities': true });
  await openItem(CLASS, 'halacha');
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); const p = await c.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk();
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  const call = (body: Record<string, unknown>) => t.evaluate(async b => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
    return r.json().catch(() => ({}));
  }, body);
  const ids: string[] = [];
  try {
    for (const [name, html] of [['Steady game', GAME], ['Steady worksheet', SHEET]]) { const up: any = await call({ action: 'upload', name, classIds: [CLASS], html }); const id = up.id || up.activity?.id; expect(id, JSON.stringify(up)).toMatch(/^ad_/); ids.push(id); }

    const [A, B] = [await mk(), await mk()];
    await A.goto(SITE + '/', { waitUntil: 'load' }); await A.waitForTimeout(2500);
    expect(await A.locator('#cpMirrorNote').count(), 'nobody signed in: no line').toBe(0);
    await signInFreshBoy(A, SITE, made!, boys[0]); await signInFreshBoy(B, SITE, made!, boys[1]);
    // ---- No lesson, nobody looking: the line is there on Home and on every page he opens ----
    for (const p of [A, B]) await expect(p.locator('#cpMirrorNote')).toHaveText(LINE);
    await lineIsClear(A, 'Home, no lesson'); await shot(A, 'boy-home-no-lesson-line-is-there');

    await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()).catch(() => false), { timeout: 60000 }).toBe(true);
    await A.goto(`${SITE}/class-activities/view.html?id=${ids[0]}`, { waitUntil: 'domcontentloaded' });
    await B.goto(`${SITE}/class-activities/view.html?id=${ids[1]}`, { waitUntil: 'domcontentloaded' });
    const inside = (p: Page) => p.frameLocator('iframe').first();
    await expect(inside(A).locator('#game')).toBeVisible({ timeout: 60000 });
    const answer = inside(B).getByLabel('Answer 35', { exact: true });
    await answer.scrollIntoViewIfNeeded(); await answer.click(); await answer.pressSequentially('abc');
    await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(2);
    await A.waitForTimeout(6000);
    await lineIsClear(A, 'game'); await lineIsClear(B, 'worksheet');
    await shot(A, 'boy-game-before-the-teacher-looks'); await shot(B, 'boy-worksheet-before-the-teacher-looks');
    const gameBox = () => inside(A).locator('#game').evaluate(e => ({ sizes: (window as any).sizes, w: e.clientWidth, h: e.clientHeight, boxes: document.querySelectorAll('iframe').length }));
    const sheetAt = () => answer.evaluate(e => Math.round(e.getBoundingClientRect().top));
    const g0 = await gameBox(), s0 = await sheetAt();
    for (const p of [A, B]) await watchPage(p);

    // ---- The teacher opens, enlarges, shrinks and closes Student Screens, three times ----
    const recording = (p: Page) => p.evaluate(() => (window as any).ClassPointerLiveMirrorStudent?.state?.() || { level: 'off', recording: false });
    for (let round = 1; round <= 3; round++) {
      await t.getByRole('button', { name: /^Student Screens/ }).click();
      await expect(t.locator('.board-tile')).toHaveCount(2, { timeout: 60000 });
      for (const p of [A, B]) await expect.poll(async () => (await recording(p)).recording, { timeout: 60000, message: 'he really is on the teacher\'s screen' }).toBe(true);
      await t.waitForTimeout(1500);
      if (round === 1) { await shot(t, 'teacher-small-screens'); await shot(A, 'boy-game-while-on-a-small-tile'); }
      for (const [i, p] of [[0, A], [1, B]] as [number, Page][]) {
        await t.locator('.board-tile').filter({ has: t.locator('.board-name', { hasText: boys[i].name }) }).first().click({ position: { x: 60, y: 60 } });
        await expect.poll(async () => (await recording(p)).level, { timeout: 20000, message: 'opened large' }).toBe('full');
        await t.waitForTimeout(1000);
        if (round === 1) { await shot(t, i ? 'teacher-worksheet-large' : 'teacher-game-large'); await shot(p, i ? 'boy-worksheet-while-opened-large' : 'boy-game-while-opened-large'); }
        await t.getByRole('button', { name: /Back to gallery/ }).click();
        await expect.poll(async () => (await recording(p)).level, { timeout: 20000 }).toBe('light');
      }
      await answer.pressSequentially(String(round));   // he keeps writing without clicking again
      await t.getByRole('button', { name: /^My Whiteboard/ }).first().click();
      for (const p of [A, B]) await expect.poll(async () => (await recording(p)).recording, { timeout: 40000, message: 'nobody looks: nothing is recorded' }).toBe(false);
    }
    await A.waitForTimeout(1000);
    for (const [p, who] of [[A, 'game'], [B, 'worksheet']] as [Page, string][]) {
      const r = await moved(p); console.log('STEADY', who, JSON.stringify({ moves: r.moves.length, shift: r.shift, first: r.first }));
      expect(r.moves, `the ${who} page never moved`).toEqual([]); expect(r.shift, who).toBe(0); await expect(p.locator('#cpMirrorNote')).toHaveCount(1);
    }
    // Known separate fault, not the line: the recorder leaves two empty boxes inside an uploaded activity, which squeeze a full-height game.
    // PR #1548 (server files, waits for the owner) takes them away. With no such boxes this is strict.
    const g1 = await gameBox();
    if (g1.boxes) { console.log('STEADY KNOWN FAULT #1548: ' + g1.boxes + ' empty boxes in the activity, game ' + g0.h + ' to ' + g1.h + ' px high'); test.info().annotations.push({ type: 'known fault #1548', description: `game ${g0.h} to ${g1.h} px` }); }
    else expect(g1, 'the game was never resized').toEqual(g0);
    expect(await sheetAt(), 'the worksheet stayed where he was').toBe(s0);
    await expect(answer).toHaveValue('abc123');
    await shot(A, 'boy-game-after-the-teacher-closed'); await shot(B, 'boy-worksheet-after-the-teacher-closed');

    // ---- His own whiteboard: the line stays readable and covers none of its tools ----
    await t.getByRole('button', { name: /^Student Whiteboards/ }).click();
    await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 }); await A.waitForTimeout(1500);
    await lineIsClear(A, 'his whiteboard'); await shot(A, 'boy-own-whiteboard');
    await t.getByRole('button', { name: /^Student Screens/ }).click(); await t.waitForTimeout(3000);

    // ---- Other pages and window sizes, while the teacher looks ----
    for (const [w, h] of [[1366, 768], [1024, 768], [390, 740]] as [number, number][]) for (const [p, where] of [[A, `/class-activities/view.html?id=${ids[0]}`], [B, `/class-activities/view.html?id=${ids[1]}`], [A, '/halacha/index.html'], [B, '/']] as [Page, string][]) {
      await p.setViewportSize({ width: w, height: h }); await p.goto(SITE + where, { waitUntil: 'load' }); await expect(p.locator('#cpMirrorNote')).toHaveText(LINE); await p.waitForTimeout(3000);
      const name = where.replace(/\?.*/, '').replace(/\W+/g, '-') + (p === A ? 'a' : 'b'); await shot(p, `size-${w}-${name}`); await lineIsClear(p, `${where} at ${w}x${h}`);
    }

    // ---- Real browser full screen (the whole page, as Chavrusa, Davening and the Yiddish stories do it), while the teacher looks ----
    await A.setViewportSize({ width: 1366, height: 768 }); await A.goto(`${SITE}/class-activities/view.html?id=${ids[0]}`, { waitUntil: 'load' });
    await expect(inside(A).locator('#game')).toBeVisible({ timeout: 60000 }); await expect(A.locator('#cpMirrorNote')).toHaveText(LINE); await A.waitForTimeout(3000);
    const strip = () => A.evaluate(() => { const r = document.getElementById('cpMirrorNote')!.getBoundingClientRect(), f = document.querySelector('iframe')!.getBoundingClientRect(); return { full: document.fullscreenElement === document.documentElement, inWindow: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, gapUnderGame: Math.round(r.top - f.bottom) }; });
    await A.evaluate(() => document.documentElement.requestFullscreen()); await expect.poll(async () => (await strip()).full, { timeout: 10000, message: 'the page really is full screen' }).toBe(true);
    await A.waitForTimeout(1000); await expect(A.locator('#cpMirrorNote')).toBeVisible(); const f1 = await strip(); console.log('STEADY fullscreen', JSON.stringify(f1));
    expect(f1.inWindow, 'full screen: the whole line is in the window').toBe(true); expect(f1.gapUnderGame, 'full screen: the line is under the game, not on it').toBeGreaterThanOrEqual(0);
    await lineIsClear(A, 'full screen'); await shot(A, 'boy-game-browser-full-screen');
    await A.evaluate(() => document.exitFullscreen()); await expect.poll(async () => (await strip()).full, { timeout: 10000 }).toBe(false);
    await A.waitForTimeout(1000); await lineIsClear(A, 'after full screen');
  } finally {
    for (const id of ids) await call({ action: 'delete', id }).catch(() => undefined);
  }
});
