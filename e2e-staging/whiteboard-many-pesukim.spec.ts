import { branchBuild } from './branch-build';
import { facesOf, madeWith, tilesWindow } from './tiles-window';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// 🔤 Hebrew tiles from several pesukim: both activities, the whole text of every pasuk on top, one board together or one for each.
// Then the activity on My Whiteboard: the teacher moves the words and checks them, the boys only watch once it is shown, and no boy gets
// a whiteboard. Last: Send, with two boys who each solve their own copy. One boy has a small Chromebook window.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="whiteboard-many-pesukim.spec.ts" -f students=5
const SITE = String(process.env.FTT_MANYPESUKIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MANYPESUKIM_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_MANYPESUKIM_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_MANYPESUKIM_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_MANYPESUKIM_SHOTS || path.join('staging-results', 'many-pesukim-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_MANYPESUKIM_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
test.setTimeout(600000);
test.use({ actionTimeout: 30000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// Used only when the pesukim site refuses the test machine: Bereishis 23, pesukim 6, 13 and 16 to 20 (Hebrew only).
const REAL: Record<number, string> = {
  6: 'שְׁמָעֵנוּ אֲדֹנִי נְשִׂיא אֱלֹהִים אַתָּה בְּתוֹכֵנוּ בְּמִבְחַר קְבָרֵינוּ קְבֹר אֶת־מֵתֶךָ',
  13: 'וַיְדַבֵּר אֶל־עֶפְרוֹן בְּאׇזְנֵי עַם־הָאָרֶץ לֵאמֹר אַךְ אִם־אַתָּה לוּ שְׁמָעֵנִי נָתַתִּי כֶּסֶף הַשָּׂדֶה קַח מִמֶּנִּי וְאֶקְבְּרָה אֶת־מֵתִי שָׁמָּה׃',
  16: 'וַיִּשְׁמַע אַבְרָהָם אֶל־עֶפְרוֹן וַיִּשְׁקֹל אַבְרָהָם לְעֶפְרֹן אֶת־הַכֶּסֶף אֲשֶׁר דִּבֶּר בְּאׇזְנֵי בְנֵי־חֵת אַרְבַּע מֵאוֹת שֶׁקֶל כֶּסֶף עֹבֵר לַסֹּחֵר׃',
  17: 'וַיָּקׇם שְׂדֵה עֶפְרוֹן אֲשֶׁר בַּמַּכְפֵּלָה אֲשֶׁר לִפְנֵי מַמְרֵא הַשָּׂדֶה וְהַמְּעָרָה אֲשֶׁר־בּוֹ וְכׇל־הָעֵץ אֲשֶׁר בַּשָּׂדֶה אֲשֶׁר בְּכׇל־גְּבֻלוֹ סָבִיב׃'
};
const FALLBACK = { he: Array.from({ length: 20 }, (_, i) => REAL[i + 1] || REAL[17]) };

type Tile = { id: string; x: number; y: number; box: string };
type Made = { activity: any; answers: Record<string, string[] | { all: string[] }> };
// One board alone is saved without a list of pages. Closed (null) while the teacher is on My Whiteboard.
const board = (p: Page) => p.evaluate(() => { const f = (window as any).ClassPointerBoards.exportBoard(); return !f || f.pages ? f : { ...f, pages: [{ act: f.activity, tiles: f.tiles || [], strokes: f.strokes || [] }] }; }) as Promise<any>;
const state = async (p: Page, i: number) => (await board(p)).pages[i] as { act: any; tiles: Tile[] };
const boxSpot = (p: Page, act: any, id: string) => p.evaluate(({ act, id }) => { const b = (window as any).ClassPointerTiles.boxLayout(act).find((x: any) => x.id === id); return { x: b.x, y: b.y + b.h * .2 }; }, { act, id });
async function drag(p: Page, where: string, from: { x: number; y: number }, to: { x: number; y: number }) {
  const r = (await p.locator(where + ' .boards-focus canvas').first().boundingBox())!;
  await p.mouse.move(r.x + from.x * r.width, r.y + from.y * r.height); await p.mouse.down();
  await p.mouse.move(r.x + (from.x + to.x) / 2 * r.width, r.y + (from.y + to.y) / 2 * r.height, { steps: 4 });
  await p.mouse.move(r.x + to.x * r.width, r.y + to.y * r.height, { steps: 4 }); await p.mouse.up();
}
// No two buttons or labels of a bar touch each other, and the whiteboard fits on the screen.
const crowded = (p: Page, bar: string) => p.evaluate(bar => {
  const seen = [...document.querySelectorAll(bar + ' button,' + bar + ' .boards-check-note,' + bar + ' .boards-title,' + bar + ' .boards-demo-private,' + bar + ' .board-score-large')].map(e => ({ t: (e.textContent || '').trim(), r: e.getBoundingClientRect() })).filter(x => x.r.width && x.r.height && x.t);
  const bad: string[] = [];
  for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) { const a = seen[i].r, b = seen[j].r; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(seen[i].t + ' / ' + seen[j].t); }
  // (On a boy's computer the whiteboard covers his home page, so the whiteboard itself is measured, not the page under it.)
  const view = document.querySelector(bar)!.parentElement!, v = view.getBoundingClientRect();
  if (view.scrollHeight > view.clientHeight + 1 || v.bottom > innerHeight + 1) bad.push('the whiteboard does not fit on the screen');
  return bad;
}, bar);

// The buttons in the teacher's top rows do not touch each other, at this size and on a smaller laptop.
async function crowdedTop(p: Page) {
  const bad: string[] = [];
  for (const [width, height] of [[1366, 768], [1280, 720], [1024, 768]]) {
    await p.setViewportSize({ width, height }); await p.waitForTimeout(500);
    bad.push(...await p.evaluate(w => {
      const me = document.querySelector('.cp-live-tiles')!, a = me.getBoundingClientRect(), out: string[] = [];
      if (a.right > innerWidth || a.width < 40) out.push(w + ': the button is not all on the screen');
      for (const e of document.querySelectorAll('button,a,select,input')) { if (e === me || me.contains(e)) continue; const b = e.getBoundingClientRect(); if (b.width && b.height && getComputedStyle(e).visibility !== 'hidden' && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(w + ': ' + (e.textContent || e.id).trim().slice(0, 40)); }
      return out;
    }, width));
  }
  await p.setViewportSize({ width: 1366, height: 768 }); await p.waitForTimeout(500);
  return bad;
}

test('several pesukim with their whole text, and an activity that works on My Whiteboard while the boys only watch', async ({ browser: plain }) => {
  const browser = await branchBuild(plain, SITE);
  const mk = async (w = 1366, h = 768, hasTouch = false, ask = true) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch }); contexts.push(ctx);
    const p = await ctx.newPage(); if (ask) p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk(1366, 768, false, false), asked: string[] = []; let yes = true;
  t.on('dialog', d => { asked.push(d.message()); (yes ? d.accept() : d.dismiss()).catch(() => undefined); });
  const tab = (id: string) => t.locator(`.cp-workspace-tab[data-workspace="${id}"]`);
  await t.route(/www\.sefaria\.org\/api\/texts\//, async route => {
    try { const r = await route.fetch({ timeout: 15000 }); const body = await r.json(); if (Array.isArray(body.he) && body.he.length) { await route.fulfill({ response: r, json: body }); return; } } catch (_) { /* refused */ }
    await route.fulfill({ json: FALLBACK, headers: { 'access-control-allow-origin': '*' } });
  });
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);

  const A = await mk(), B = await mk(1280, 720, true);
  await Promise.all([A, B].map(async (p, i) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await p.locator('#studentNameInput').fill(boys[i].name); await p.locator('#classPinInput').fill(boys[i].passcode); await p.locator('#studentSignInBtn').click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  }));
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(2);
  const W = tilesWindow(t), { dialog, picker, editor } = W, practice = t.getByRole('dialog', { name: 'My practice board' });
  const entry = t.locator('#cpHebrewTiles');
  const fitsScreen = async () => { expect(await W.clean()).toEqual([]); return true; };
  // Exactly these pesukim.
  const pesukim = async (...want: number[]) => { await W.perek(23); await W.tap(...want); };
  const spy = () => t.evaluate(() => { const w = window as any, P = w.ClassPointerPosuk, make = P.make; w.__made = []; w.ClassPointerPosuk.make = (...a: any[]) => { const m = make(...a); w.__made.push(m); return m; }; });
  await spy();
  // The page also makes boards just to count the words. The one that was really used carries its place in the sefer ("… · …").
  const lastMade = async (p: Page) => await madeWith(t, facesOf((await state(p, 0)).act)) as Made;

  // What a boy's page got about whiteboards, and what he sees.
  const watchBoy = (p: Page) => p.evaluate(() => { const X = (window as any).ClassPointerBoards; const w = window as any; w.__got = []; if (!X?.fromTeacher) return; const f = X.fromTeacher; X.fromTeacher = (m: any) => { w.__got.push(JSON.stringify(m)); return f(m); }; });
  const hisBoard = (p: Page) => p.evaluate(() => { const b = document.querySelector('#myBoard') as HTMLElement | null; return !!b && b.getClientRects().length > 0; });
  for (const p of [A, B]) await watchBoy(p);
  const noBoards = async (when: string) => { for (const p of [A, B]) expect(await hisBoard(p), when + ': no whiteboard on a boy’s screen').toBe(false); expect(await t.evaluate(() => (document.querySelector('#boardsView') as HTMLElement).hidden), when).toBe(true); };
  const texts = () => t.evaluate(() => [...document.querySelectorAll('.boards-src-text p')].map(p => (p.textContent || '').replace(/^\S+ /, '').replace(/׃/g, ':').replace(/\s+/g, ' ').trim()));

  // ---- Two pesukim: both activities are there, and My Whiteboard only ----
  await expect(entry).toBeEnabled({ timeout: 60000 }); await entry.click(); await expect(W.next).toBeDisabled(); await pesukim(16, 17);
  const both0 = await texts(); await shot(t, 'step-1-two-pesukim');
  for (const k of ['meaning', 'shoresh'] as const) { await W.activity(k); await expect(W.count).toHaveText(/\d+ of 40 words/); await expect(W.words.first()).toBeVisible(); await shot(t, 'step-2-' + k); }
  await W.activity('text'); await W.boards('together');
  const both = await texts(); expect(both).toHaveLength(2); expect(both).toEqual(both0); await W.activity('meaning');
  for (const [w, h] of [[1024, 768], [1280, 720], [1366, 650], [1366, 768]]) { await t.setViewportSize({ width: w, height: h }); await t.waitForTimeout(500); if (h !== 768 || w !== 1366) await shot(t, 'teacher-two-pesukim-window-' + w + 'x' + h); expect(await fitsScreen(), w + ' wide: the window fits without scrolling').toBe(true); }
  await shot(t, 'teacher-two-pesukim-both-activities');

  // ---- Check words: what is not in the list, and what has nothing to match ----
  await W.activity('shoresh'); await picker.getByRole('button', { name: /Check words/ }).click(); await expect(editor).toBeVisible();
  await expect(editor).toContainText(/ready/); await expect(editor).not.toContainText(/not in our list yet/); await expect(editor).toContainText(/nothing to match/);
  expect(await editor.locator('.boards-tiles-word input').evaluateAll(list => list.filter(e => { const i = e as HTMLInputElement, s = getComputedStyle(i), c = document.createElement('canvas').getContext('2d')!; c.font = s.font; return !i.value && i.clientWidth && c.measureText(i.placeholder).width > i.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + 1; }).length), 'no hint is cut off').toBe(0);
  expect(await fitsScreen()).toBe(true); await shot(t, 'teacher-check-words-says-why');
  const all = editor.getByRole('button', { name: /Show all \d+ words/ }); if (await all.count()) { await all.click(); await shot(t, 'teacher-check-words-all'); expect(await fitsScreen()).toBe(true); }
  // The last word of a pasuk is looked up like any other (28 Dec 2026: its end mark hid it), with two pesukim and with one.
  const lastWord = () => editor.locator('.boards-tiles-word').last().evaluate(e => ({ word: (e.querySelector('span')?.textContent || '').normalize('NFD').replace(/[^א-ת:׃]/g, ''), label: (e.querySelector('input') as HTMLInputElement).value }));
  expect(await lastWord(), 'two pesukim, the last word of pasuk 17').toEqual({ word: 'סביב', label: 'סבב' });
  await W.back();
  await pesukim(17); await W.check('meaning');
  expect(await lastWord(), 'one pasuk, the last word of pasuk 17').toEqual({ word: 'סביב', label: 'around' });
  await shot(t, 'teacher-one-pasuk-last-word-is-known'); await W.back(); await pesukim(16, 17); await W.activity('meaning');

  // ---- Together, privately: every word of both pesukim is on top of the board they are on ----
  const boardsOf = () => t.evaluate(() => (window as any).__shown as any[]);
  await t.evaluate(() => { const w = window as any, T = w.ClassPointerTiles, paint = T.paint; w.__shown = []; T.paint = (...a: any[]) => { const s = JSON.stringify(a[3]); if (!w.__shown.some((x: any) => JSON.stringify(x) === s)) w.__shown.push(a[3]); return paint(...a); }; });
  const promised = await W.tabs.count() || 1, previewed: string[][] = [];
  for (let i = 0; i < promised; i++) { if (promised > 1) await W.tabs.nth(i).click(); previewed.push(await W.words.allInnerTexts()); }
  await W.tryIt(); await expect(practice).toBeVisible();
  // Every board the card promised is there. (The page number appears a moment after the practice board.)
  if (promised > 1) await expect(practice.getByText('Page 1 of ' + promised)).toBeVisible();
  const pagesOf = async () => { const label = practice.getByText(/Page \d+ of \d+/); return await label.count() ? Number((await label.first().innerText()).match(/of (\d+)/)![1]) : 1; };
  const total = await pagesOf(); expect(total).toBe(promised); await t.waitForTimeout(800); await shot(t, 'teacher-try-it-two-pesukim');
  for (let i = 1; i < total; i++) { await practice.locator('.board-pages-step').last().click(); await t.waitForTimeout(600); await shot(t, 'teacher-try-it-board-' + (i + 1)); }
  const seen = (await boardsOf()).flatMap(a => a.source.map((s: any) => s.text)); for (const x of both) expect(seen, 'the whole pasuk is on a board').toContain(x);
  expect((await boardsOf()).flatMap(a => a.tiles.map((x: any) => x.text.replace(/[^א-ת:׃]/g, ''))), 'the last word is on a tile').toContain('סביב');
  for (const [i, words] of previewed.entries()) expect((await boardsOf()).some(a => JSON.stringify(a.tiles.map((x: any) => x.text)) === JSON.stringify(words)), 'board ' + (i + 1) + ' is the one in the preview').toBe(true);
  await noBoards('practice'); await practice.getByRole('button', { name: '✕' }).click();

  // ---- One board for each pasuk ----
  await W.boards('each'); await expect(W.tabs).toHaveCount(2); await expect(W.tabs.nth(1)).toHaveText('Pasuk י״ז'); await W.tabs.nth(1).click(); await shot(t, 'step-2-second-pasuk');
  await W.tryIt(); await expect(practice.getByText(/Page 1 of [2-9]/)).toBeVisible();
  await shot(t, 'teacher-one-board-for-each-pasuk'); await practice.getByRole('button', { name: '✕' }).click();

  // ---- A phrase: the whole pasuk is printed, the phrase stands out ----
  await pesukim(17); const words = picker.locator('.boards-src-word'); await words.nth(0).click(); await words.nth(10).click();
  await t.evaluate(() => { (window as any).__shown.length = 0; });
  await W.activity('meaning'); await W.tryIt(); await expect(practice).toBeVisible(); await t.waitForTimeout(600);
  const phrase = (await boardsOf())[0].source[0]; expect(phrase.part).toEqual([0, 10]); expect(phrase.text).toBe(both[1]);
  await shot(t, 'teacher-a-phrase-in-its-whole-pasuk'); await practice.getByRole('button', { name: '✕' }).click();

  // ---- My Whiteboard: the words move there ----
  await pesukim(1, 3); await W.activity('meaning'); await W.boards('together'); await W.to('mine'); expect(await fitsScreen()).toBe(true); await shot(t, 'step-3-where-should-it-go');
  await W.next.click();
  await expect(dialog).toBeHidden({ timeout: 45000 });
  const live = () => t.evaluate(() => { const on = (window as any).ClassPointerPdf.liveActivity(); return on ? { id: on.id, act: on.state.act, tiles: on.state.tiles, answers: on.state.answers, result: on.state.result } : null; }) as Promise<any>;
  await expect.poll(async () => !!(await live()), { timeout: 20000 }).toBe(true);
  expect(await t.evaluate(() => (window as any).ClassPointerPdf.isBoardShared())).toBe(false);
  const tools = t.locator('.cp-live-tiles'), check = tools.getByRole('button', { name: /Check answers/ }); await expect(check).toBeDisabled();
  const onMine = (x: number, y: number) => t.evaluate(([x, y]) => { const w = window as any, id = w.ClassPointerPdf.liveActivity().id, [a, b] = w.ClassPointerBridge.highlights().find((s: any) => s.id === id).points, r = document.querySelector('#pdfContent')!.getBoundingClientRect(); return { x: r.left + (a.x + (b.x - a.x) * x) * r.width, y: r.top + (a.y + (b.y - a.y) * y) * r.height }; }, [x, y]);
  const moveMine = async (id: string, box: string, hold?: () => Promise<void>) => {
    const s = await live(), from = s.tiles.find((x: Tile) => x.id === id), to = await boxSpot(t, s.act, box);
    // As a person does: point at the word, and press when the hand shows. A board that takes longer than 3 seconds for that is too slow.
    await expect.poll(async () => { const at = await onMine(from.x, from.y); await t.mouse.move(at.x + 1, at.y); await t.mouse.move(at.x, at.y); return t.evaluate(() => (document.querySelector('#pdfContent') as HTMLElement).style.cursor); }, { timeout: 3000, intervals: [50, 100, 200], message: 'the hand shows on the word' }).toBe('grab');
    const a = await onMine(from.x, from.y), b = await onMine(to.x, to.y - .02);
    await t.mouse.down(); await t.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); if (hold) await hold(); await t.mouse.move(b.x, b.y, { steps: 4 }); await t.mouse.up();
    await expect.poll(async () => (await live()).tiles.find((x: Tile) => x.id === id).box, { timeout: 10000 }).toBe(box);
  };
  const right = (s: any, box: string) => (s.answers[box] as string[]).find(id => !s.tiles.find((x: Tile) => x.id === id).box)!;
  let s = await live(); const boxes = s.act.boxes.map((b: any) => b.id) as string[];
  await moveMine(right(s, boxes[0]), boxes[0]);
  await noBoards('working on my own whiteboard');
  for (const p of [A, B]) expect(((await p.evaluate(() => (window as any).__got)) as string[]).filter(x => /tiles|answers|picture/i.test(x)), 'nothing about it was sent').toEqual([]);
  expect(await crowdedTop(t)).toEqual([]); await shot(t, 'teacher-moves-words-on-my-whiteboard-private');
  // Undo takes the word back.
  await t.keyboard.press('Control+z'); await expect.poll(async () => (await live()).tiles.filter((x: Tile) => x.box).length, { timeout: 10000 }).toBe(0);

  // ---- Shown to the class: the boys watch, on the lesson picture, and get no whiteboard of their own ----
  await t.locator('[data-action="quick-stop"]').click();
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerPdf.isBoardShared()), { timeout: 20000 }).toBe(true);
  const picture = (p: Page) => p.evaluate(() => { const v = document.querySelector('#fttTeacherLessonOverlay video') as HTMLVideoElement | null; if (!v || !v.videoWidth) return ''; const c = document.createElement('canvas'); c.width = 160; c.height = 90; const x = c.getContext('2d')!; x.drawImage(v, 0, 0, 160, 90); return [...x.getImageData(0, 0, 160, 90).data].filter((_, i) => i % 4 === 0).map(n => n >> 4).join(''); });
  const differs = (a: string, b: string) => { let n = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) n++; return n; };
  for (const p of [A, B]) await expect.poll(async () => (await picture(p)).length, { timeout: 60000, message: 'the boy sees the whiteboard' }).toBeGreaterThan(100);
  await A.waitForTimeout(2500); const start = await picture(A);
  s = await live(); let moving = '';
  await moveMine(right(s, boxes[0]), boxes[0], async () => { await t.waitForTimeout(2500); moving = await picture(A); });
  expect(differs(start, moving), 'the word moves on the boy’s screen while the teacher drags it').toBeGreaterThan(20);
  for (const box of boxes.slice(1)) { const now = await live(); await moveMine(right(now, box), box); }
  // One wrong pair, checked in front of the class.
  s = await live(); const two = boxes.filter(b => !(s.answers[b] as string[]).includes(s.tiles.find((x: Tile) => x.box === boxes[0]).id)).slice(0, 1)[0];
  const first = s.tiles.find((x: Tile) => x.box === boxes[0]).id, second = s.tiles.find((x: Tile) => x.box === two).id;
  const up = await onMine(.5, .9), at = s.tiles.find((x: Tile) => x.id === first), grab = await onMine(at.x, at.y), free = await onMine(.5, .3);
  expect(s.tiles.some((x: Tile) => Math.abs(x.x - .5) < .1 && Math.abs(x.y - .3) < .1), 'no word lies above the boxes').toBe(false);
  expect(await t.evaluate(act => (window as any).ClassPointerTiles.boxLayout(act).some((b: any) => Math.abs(b.x - .5) <= b.w / 2 && Math.abs(b.y - .3) <= b.h / 2), s.act), 'there is no box there').toBe(false);
  await t.mouse.move(grab.x, grab.y); await t.mouse.down(); await t.mouse.move(up.x, up.y, { steps: 3 }); await t.mouse.move(free.x, free.y, { steps: 3 }); await t.mouse.up();
  await expect.poll(async () => (await live()).tiles.find((x: Tile) => x.id === first).box).toBe('');
  await moveMine(second, boxes[0]); await moveMine(first, two);
  await expect(check).toBeEnabled(); await check.click();
  await expect(tools.locator('[role=status]')).toHaveText(new RegExp((boxes.length - 2) + ' of ' + boxes.length + ' right'));
  await A.waitForTimeout(2500); await shot(t, 'teacher-checked-two-wrong'); await shot(A, 'boy-A-watches-the-check'); await shot(B, 'boy-B-watches-on-a-small-screen');
  await tools.getByRole('button', { name: /Try again/ }).click();
  await expect.poll(async () => (await live()).tiles.filter((x: Tile) => x.box).length).toBe(boxes.length - 2);
  for (const box of [boxes[0], two]) { const now = await live(); await moveMine(right(now, box), box); }
  await check.click(); await expect(tools.locator('[role=status]')).toHaveText(new RegExp('All ' + boxes.length + ' right'));
  await noBoards('shown to the class');
  for (const p of [A, B]) expect((await p.evaluate(() => (window as any).__got) as string[]).join(' '), 'no answers and no score reach a boy').not.toMatch(/answers|"right"|"marks":\{"b/);
  expect(await crowdedTop(t)).toEqual([]); await shot(t, 'teacher-all-right-shown-to-the-class'); await A.waitForTimeout(2000); await shot(A, 'boy-A-sees-all-right');

  // A still picture stays a still picture, on a page of its own, and the activity keeps working on its page.
  const pages = await t.evaluate(() => (window as any).ClassPointerPdf.pagesInfo().count);
  await t.evaluate(() => (window as any).ClassPointerPdf.addPage(false)); await expect(tools).toBeHidden({ timeout: 10000 });
  await t.evaluate(() => (window as any).ClassPointerPdf.showPage(0)); await expect.poll(async () => !!(await live()), { timeout: 15000 }).toBe(true);
  expect((await live()).tiles.every((x: Tile) => !!x.box)).toBe(true); expect(pages).toBeGreaterThan(0);

  // ---- Send: only now, after a yes, each boy gets his own fresh copy of the two pesukim ----
  await entry.click(); await pesukim(1, 3); await W.activity('shoresh'); await W.boards('together'); asked.length = 0;
  const sentFaces = await W.preview();
  await W.to('students'); expect(asked).toEqual([]); await W.next.click(); await expect(dialog).toBeHidden({ timeout: 60000 }); expect(asked.length).toBeGreaterThan(0);
  for (const p of [A, B]) { await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 }); await expect.poll(async () => (await state(p, 0))?.act?.source?.length, { timeout: 45000 }).toBe(2); expect(JSON.stringify(await board(p))).not.toMatch(/answers/); expect((await state(p, 0)).tiles.every(x => !x.box)).toBe(true); }
  for (const p of [A, B]) expect(facesOf((await state(p, 0)).act), 'each boy got the board of the preview').toEqual(sentFaces);
  const sent = await lastMade(A); expect((await state(A, 0)).act.source.map((x: any) => x.text)).toEqual(sent.activity.source.map((x: any) => x.text));
  for (const [i, p] of [A, B].entries()) {
    for (const b of sent.activity.boxes) { const now = await state(p, 0), id = (sent.answers[b.id] as string[]).find(x => !now.tiles.find(y => y.id === x)!.box)!; await drag(p, '#myBoard', now.tiles.find(x => x.id === id)!, await boxSpot(p, now.act, b.id)); await expect.poll(async () => (await state(p, 0)).tiles.find(x => x.id === id)?.box).toBe(b.id); }
    await p.locator('#myBoard').getByRole('button', { name: /Check answers/ }).click(); await expect(p.locator('#myBoard .boards-check-note')).toHaveText(new RegExp('All ' + sent.activity.boxes.length + ' right'), { timeout: 15000 });
    await shot(p, 'boy-' + 'AB'[i] + '-two-pesukim-his-own-board'); expect(await crowded(p, '#myBoard .boards-bar')).toEqual([]);
  }
  await A.reload({ waitUntil: 'domcontentloaded' }); await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 });
  await expect.poll(async () => (await state(A, 0))?.act?.source?.length, { timeout: 30000 }).toBe(2); expect((await state(A, 0)).tiles.every(x => !!x.box)).toBe(true);
  await t.waitForTimeout(1500); await shot(t, 'teacher-grid-after-send');
});
