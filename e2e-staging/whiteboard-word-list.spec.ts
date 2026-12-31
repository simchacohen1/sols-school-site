import { branchBuild } from './branch-build';
import { facesOf, madeWith, tilesWindow } from './tiles-window';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// 🔤 Hebrew tiles, the reviewed words of Bereishis 23 and 24:1-3, with the real pesukim: every word has its English (names too), Find the
// Shoresh has nouns by their base word, Check words says why a word is left out, a word can be changed or removed, and two boys each
// solve their own copy. (tests/class-pointer-word-list.test.cjs checks the same words without a browser.)
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="whiteboard-word-list.spec.ts" -f students=5
const SITE = String(process.env.FTT_WORDLIST_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WORDLIST_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_WORDLIST_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_WORDLIST_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_WORDLIST_SHOTS || path.join('staging-results', 'word-list-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_WORDLIST_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
test.setTimeout(600000);
test.use({ actionTimeout: 30000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// Every word of these pesukim in order: word | English | shoresh or base word. "(name)" and so on = left out, and why.
const REVIEWED: Record<string, { word: string; meaning: string; shoresh: string }[]> = {};
{ let place = ''; for (const line of fs.readFileSync(path.resolve('tests/fixtures/hebrew-tiles-words-bereishis-23-24.txt'), 'utf8').trim().split(/\r?\n/)) { if (/^\d+:\d+$/.test(line)) { place = line; REVIEWED[place] = []; continue; } const [word, meaning, shoresh] = line.split(' | '); REVIEWED[place].push({ word, meaning, shoresh }); } }
// Used only when the pesukim site refuses the test machine.
const textOf = (perek: number, n: number) => (REVIEWED[perek + ':' + n] || REVIEWED[Object.keys(REVIEWED).find(at => at.startsWith(perek + ':'))!]).map(w => w.word).join(' ').replace(/־ /g, '־') + '׃';
const known = (perek: number, pesukim: number[], kind: 'meaning' | 'shoresh') => pesukim.flatMap(n => REVIEWED[perek + ':' + n]).map(w => w[kind]).filter(x => !x.startsWith('('));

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

test('every word of Bereishis 6:19, 23 and 24 has its English, nouns have their base word, and two boys solve their own boards', async ({ browser: plain }) => {
  const browser = await branchBuild(plain, SITE);
  const mk = async (w = 1366, h = 768, hasTouch = false, ask = true) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch }); contexts.push(ctx);
    const p = await ctx.newPage(); if (ask) p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk(); let source = 'the real pesukim';
  await t.route(/www\.sefaria\.org\/api\/texts\//, async route => {
    try { const r = await route.fetch({ timeout: 15000 }); const body = await r.json(); if (Array.isArray(body.he) && body.he.length) { await route.fulfill({ response: r, json: body }); return; } } catch (_) { /* refused */ }
    source = 'the test file'; const perek = Number(/\.(\d+)/.exec(new URL(route.request().url()).pathname)![1]);
    await route.fulfill({ json: { he: Array.from({ length: 67 }, (_, i) => textOf(perek, i + 1)) }, headers: { 'access-control-allow-origin': '*' } });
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
  const W = tilesWindow(t), { dialog, editor } = W, practice = t.getByRole('dialog', { name: 'My practice board' });
  await t.evaluate(() => { const w = window as any, P = w.ClassPointerPosuk, make = P.make; w.__made = []; w.ClassPointerPosuk.make = (...a: any[]) => { const m = make(...a); w.__made.push(m); return m; }; });
  const hasBoard = (p: Page) => p.evaluate(() => { const b = document.querySelector('#myBoard') as HTMLElement | null; return !!b && b.getClientRects().length > 0; });
  const sizes = async (what: string) => {
    for (const [w, h] of [[1024, 768], [1280, 720], [1366, 768]]) { await t.setViewportSize({ width: w, height: h }); await t.waitForTimeout(500); expect(await W.clean(), what + ' ' + w + 'x' + h).toEqual([]); }
  };
  const shown = () => editor.locator('.boards-tiles-word').evaluateAll(all => all.map(e => ({ word: e.querySelector('span')!.textContent || '', label: (e.querySelector('input') as HTMLInputElement).value, why: (e.querySelector('input') as HTMLInputElement).placeholder })));
  const allBoxes = async () => { const out: string[] = [], tabs = await W.tabs.count(); for (let i = 0; i < (tabs || 1); i++) { if (tabs) await W.tabs.nth(i).click(); await expect(W.boxes.first()).toBeVisible(); out.push(...await W.boxes.allInnerTexts()); } return out; };

  // ---- 23:17, the owner's pasuk: the preview has every word ----
  await expect(t.locator('#cpHebrewTiles')).toBeEnabled({ timeout: 60000 }); await t.locator('#cpHebrewTiles').click();
  await W.perek(23); await W.tap(17); await W.activity('meaning');
  await expect(W.count).toHaveText(/^20 of 20 words/); expect((await allBoxes()).sort()).toEqual(known(23, [17], 'meaning').sort());
  await sizes('23:17 meaning'); await shot(t, 'teacher-23-17-match-the-meaning');
  await W.activity('shoresh'); await expect(W.count).toHaveText(/^11 of 20 words/); expect((await allBoxes()).sort()).toEqual(known(23, [17], 'shoresh').sort());
  await sizes('23:17 shoresh'); await shot(t, 'teacher-23-17-find-the-shoresh');
  await W.check('shoresh'); const why = await shown(); expect(why).toHaveLength(20);
  for (const [word, reason] of [['עפרון', 'a name'], ['אשר', 'small word']]) expect(why.find(x => x.word.replace(/[^א-ת]/g, '') === word)!.why).toBe(reason);
  await expect(editor).not.toContainText(/not in our list yet/); expect(await W.clean()).toEqual([]); await shot(t, 'teacher-23-17-check-words'); await W.back();

  // ---- 6:19, where only five of fourteen words were ready ----
  await W.perek(6); await W.tap(19); await W.activity('meaning'); await expect(W.count).toHaveText(/^14 of 14 words/);
  expect((await allBoxes()).sort()).toEqual(known(6, [19], 'meaning').sort()); await sizes('6:19 meaning'); await shot(t, 'teacher-6-19-match-the-meaning');
  await W.activity('shoresh'); expect((await allBoxes()).sort()).toEqual(known(6, [19], 'shoresh').sort()); await shot(t, 'teacher-6-19-find-the-shoresh');

  // ---- 6:19, the whole of perek 23 and of perek 24, read by the page itself from the pesukim it loaded ----
  await W.perek(24);
  for (const [perek, last] of [[6, 19], [23, 20], [24, 67]]) {
    const got = await t.evaluate(async ({ perek, last }) => {
      const w = window as any, find = w.ClassPointerPosuk.lookup(w.ShorashimBank, w.FTT_CHUMASH_VOCAB, w.ClassPointerWordList), text = await w.ChazaraPesukimText.loadPerek('Bereishis', perek);
      return text.slice(0, last).map((x: string, i: number) => ['meaning', 'shoresh'].map(kind => w.ClassPointerPosuk.passageRows(kind, [{ text: x, place: { book: 'Bereishis', perek, pasuk: i + 1 } }], find, w.ClassPointerTiles.sourceWords).map((r: any) => r.word + ' ' + (r.label || '(' + r.why + ')'))));
    }, { perek, last });
    for (let i = perek === 6 ? 18 : 0; i < last; i++) for (const [k, kind] of (['meaning', 'shoresh'] as const).entries()) expect(got[i][k], perek + ':' + (i + 1) + ' ' + kind).toEqual(REVIEWED[perek + ':' + (i + 1)].map(x => x.word + ' ' + x[kind]));
  }

  // ---- A long pasuk of the new ones: every word is on one of its boards ----
  await W.tap(30); await W.activity('meaning'); expect((await allBoxes()).sort()).toEqual(known(24, [30], 'meaning').sort()); await sizes('24:30 meaning'); await shot(t, 'teacher-24-30-match-the-meaning');

  // ---- 24:1-3 for Thursday: a word is changed, another removed, and the teacher tries it alone ----
  await W.tap(1, 2, 3); await W.activity('meaning'); await expect(W.count).toHaveText(/^40 of 41 words/);
  await sizes('24:1-3 meaning'); await shot(t, 'teacher-24-1-to-3-match-the-meaning');
  await W.check('meaning'); const words = editor.locator('.boards-tiles-word input');
  await words.nth(1).fill('an old man'); await words.nth(2).fill(''); await shot(t, 'teacher-24-1-to-3-check-words'); await W.keepWords();
  await expect(W.count).toHaveText(/^39 of 41 words/); const mine = await allBoxes(); expect(mine).toContain('an old man'); expect(mine).not.toContain('he came'); expect(mine).not.toContain('old');
  await W.tryIt(); await expect(practice).toBeVisible(); await t.waitForTimeout(600); await shot(t, 'teacher-24-1-to-3-try-it');
  for (const p of [A, B]) expect(await hasBoard(p), 'no boy gets a board before Send').toBe(false);
  await practice.getByRole('button', { name: '✕' }).click();

  // ---- Find the Shoresh of 24:1-3, sent: each boy solves his own copy, nouns too ----
  await W.activity('shoresh'); await expect(W.count).toHaveText(/^23 of 41 words/); await sizes('24:1-3 shoresh'); await shot(t, 'teacher-24-1-to-3-find-the-shoresh');
  expect((await allBoxes()).sort()).toEqual(known(24, [1, 2, 3], 'shoresh').sort());
  await W.to('students'); await W.next.click(); await expect(dialog).toBeHidden({ timeout: 60000 });
  for (const [i, p] of [A, B].entries()) {
    await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 }); await expect.poll(async () => (await board(p))?.pages?.length || 0, { timeout: 45000 }).toBeGreaterThan(0);
    await p.waitForTimeout(1500); const pages = (await board(p)).pages.length; expect(JSON.stringify(await board(p))).not.toMatch(/answers/);
    expect((await board(p)).pages.flatMap((x: any) => x.act.boxes.map((b: any) => b.label)).sort()).toEqual(known(24, [1, 2, 3], 'shoresh').sort());
    for (let n = 0; n < pages; n++) {
      if (n) { await p.locator('#myBoard .board-pages-step').last().click(); await p.waitForTimeout(600); }
      const start = await state(p, n), made = await madeWith(t, facesOf(start.act)) as Made; expect(start.act.instruction).toContain('shoresh or base word');
      if (!n) await shot(p, 'boy-' + 'AB'[i] + '-24-1-to-3-his-board');
      for (const b of made.activity.boxes) { const now = await state(p, n), id = (made.answers[b.id] as string[]).find(x => !now.tiles.find(y => y.id === x)!.box)!; await drag(p, '#myBoard', now.tiles.find(x => x.id === id)!, await boxSpot(p, now.act, b.id)); await expect.poll(async () => (await state(p, n)).tiles.find(x => x.id === id)?.box).toBe(b.id); }
      await p.locator('#myBoard').getByRole('button', { name: /Check answers/ }).click(); await expect(p.locator('#myBoard .boards-check-note')).toHaveText(new RegExp('All ' + made.activity.boxes.length + ' right'), { timeout: 15000 });
      await shot(p, 'boy-' + 'AB'[i] + '-24-1-to-3-all-right-' + (n + 1));
    }
  }
  await t.waitForTimeout(1500); await shot(t, 'teacher-grid-after-both-boys');
  await A.reload({ waitUntil: 'domcontentloaded' }); await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 });
  await expect.poll(async () => ((await board(A))?.pages || []).every((x: any) => x.tiles.length && x.tiles.every((y: Tile) => !!y.box)), { timeout: 30000 }).toBe(true);
  test.info().annotations.push({ type: 'pesukim', description: source }); console.log('Pesukim came from: ' + source);
});
