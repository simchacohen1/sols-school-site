import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Student Whiteboards → 🔤 Hebrew tiles → 🎨 Style: font, size, color, bold, spacing and place, for Just show text and for tiles.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="whiteboard-text-style.spec.ts" -f students=5
const SITE = String(process.env.FTT_BOARDSTYLE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_BOARDSTYLE_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_BOARDSTYLE_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_BOARDSTYLE_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_BOARDSTYLE_SHOTS || path.join('staging-results', 'board-style-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_BOARDSTYLE_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
test.setTimeout(600000);
test.use({ actionTimeout: 30000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// Used only when the pesukim site refuses the test machine (it blocks some data centers): Bereishis 1:1-5, Hebrew only.
const FALLBACK = { he: [
  'בְּרֵאשִׁ֖ית בָּרָ֣א אֱלֹהִ֑ים אֵ֥ת הַשָּׁמַ֖יִם וְאֵ֥ת הָאָֽרֶץ׃',
  'וְהָאָ֗רֶץ הָיְתָ֥ה תֹ֙הוּ֙ וָבֹ֔הוּ וְחֹ֖שֶׁךְ עַל־פְּנֵ֣י תְה֑וֹם וְר֣וּחַ אֱלֹהִ֔ים מְרַחֶ֖פֶת עַל־פְּנֵ֥י הַמָּֽיִם׃',
  'וַיֹּ֥אמֶר אֱלֹהִ֖ים יְהִ֣י א֑וֹר וַֽיְהִי־אֽוֹר׃',
  'וַיַּ֧רְא אֱלֹהִ֛ים אֶת־הָא֖וֹר כִּי־ט֑וֹב וַיַּבְדֵּ֣ל אֱלֹהִ֔ים בֵּ֥ין הָא֖וֹר וּבֵ֥ין הַחֹֽשֶׁךְ׃',
  'וַיִּקְרָ֨א אֱלֹהִ֤ים ׀ לָאוֹר֙ י֔וֹם וְלַחֹ֖שֶׁךְ קָ֣רָא לָ֑יְלָה וַֽיְהִי־עֶ֥רֶב וַֽיְהִי־בֹ֖קֶר י֥וֹם אֶחָֽד׃', ...Array(23).fill(''), 'א ב ג ד ה ו ז ח ט י כ ל מ נ ס ע פ צ ק ר ש ת'] };

type Tile = { id: string; x: number; y: number; box: string };
const board = (p: Page) => p.evaluate(() => (window as any).ClassPointerBoards.exportBoard()) as Promise<any>;
const canvasOf = (p: Page, where: string) => p.locator(where + ' .boards-focus canvas').first();
// Drags one word (from where it is) into a box, on a boy's board or on the teacher's practice board.
async function dragOn(p: Page, where: string, act: any, tile: Tile, boxId: string) {
  const r = (await canvasOf(p, where).boundingBox())!;
  const to = await p.evaluate(({ act, boxId }) => (window as any).ClassPointerTiles.boxLayout(act).find((b: any) => b.id === boxId), { act, boxId });
  await p.mouse.move(r.x + tile.x * r.width, r.y + tile.y * r.height); await p.mouse.down();
  await p.mouse.move(r.x + (tile.x + to.x) / 2 * r.width, r.y + (tile.y + to.y) / 2 * r.height, { steps: 4 });
  await p.mouse.move(r.x + to.x * r.width, r.y + to.y * r.height, { steps: 4 }); await p.mouse.up();
}
const state = async (p: Page, i: number) => (await board(p)).pages[i] as { act: any; tiles: Tile[]; strokes: any[] };
test('🎨 Style: the teacher chooses how a passage and tiles look before sending, each board keeps its own look, and every boy gets the same', async ({ browser }) => {
  const mk = async (w = 1366, h = 768) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx);
    // A preview address is not in the staging bucket's CORS list, so opening a saved file would be blocked by the browser here only.
    await ctx.route(/firebasestorage\.googleapis\.com/, async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      try { const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } }); } catch (_) { await route.abort().catch(() => undefined); }
    });
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk();
  let source = 'the real pesukim';
  await t.route(/www\.sefaria\.org\/api\/texts\//, async route => {
    try { const r = await route.fetch({ timeout: 15000 }); const body = await r.json(); if (Array.isArray(body.he) && body.he.length) { await route.fulfill({ response: r, json: body }); return; } } catch (_) { /* refused */ }
    source = 'the built-in copy (the pesukim site refused the test machine)';
    await route.fulfill({ json: FALLBACK, headers: { 'access-control-allow-origin': '*' } });
  });
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);

  const A = await mk(), B = await mk(1280, 720);
  await Promise.all([A, B].map(async (p, i) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await p.locator('#studentNameInput').fill(boys[i].name); await p.locator('#classPinInput').fill(boys[i].passcode); await p.locator('#studentSignInBtn').click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  }));
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(2);
  // The teacher's own whiteboard already has something on it. It must still be there at the end.
  await t.evaluate(() => (document.getElementById('openWhiteboard') as HTMLButtonElement).click());
  await expect.poll(() => t.evaluate(() => !!(window as any).ClassPointerPdf.importInfo()), { timeout: 30000 }).toBe(true);
  await t.evaluate(() => (window as any).ClassPointerPdf.addImportedPages([{ strokes: [{ tool: 'text', color: '#1f2937', size: .02, text: 'KEEP THIS', points: [{ x: .1, y: .1 }, { x: .4, y: .2 }] }] }]));
  await t.getByRole('button', { name: /^Student Whiteboards/ }).click();
  for (const p of [A, B]) await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);


  const dialog = t.getByRole('dialog', { name: 'Hebrew word tiles' }), picker = dialog.locator('.boards-tiles-pick');
  const nums = picker.getByRole('group', { name: 'Posuk', exact: true }), cards = picker.locator('.boards-tiles-card');
  const clean = () => dialog.locator('.boards-tiles-panel').evaluate(e => {
    const r = e.getBoundingClientRect(), bad: string[] = [];
    if (e.scrollHeight > e.clientHeight + 1) bad.push('scrolls ' + e.scrollHeight + '>' + e.clientHeight);
    if (r.top < 0 || r.bottom > innerHeight) bad.push('off screen');
    for (let x = r.left + 6; x < r.right - 4; x += 40) for (let y = r.top + 6; y < r.bottom - 4; y += 20) { const hit = document.elementFromPoint(x, y); if (!hit || !e.contains(hit)) bad.push(`${x},${y} ${(hit as HTMLElement)?.className || hit?.tagName}`); }
    return bad;
  });
  const style = dialog.getByRole('group', { name: 'Style', exact: true }), openStyle = picker.getByRole('button', { name: /^🎨 Style/ });
  const choose = (group: string, name: string) => style.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true }).click();
  const use = async () => { await style.getByRole('button', { name: /Use this style/ }).click(); await expect(style).toHaveCount(0); };
  // Do any two controls of the window touch?
  const touching = () => dialog.locator('.boards-tiles-panel').evaluate(e => {
    const seen = [...e.querySelectorAll('button,select,canvas')].filter(x => x.getClientRects().length).map(x => ({ t: x.getAttribute('aria-label') || x.textContent || '', r: x.getBoundingClientRect() })), bad: string[] = [];
    for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) { const a = seen[i].r, b = seen[j].r; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(seen[i].t + ' / ' + seen[j].t); }
    return bad;
  });
  const inked = () => style.locator('canvas').evaluateAll(list => list.map(c => { const x = c as HTMLCanvasElement, d = x.getContext('2d')!.getImageData(0, 0, x.width, x.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 200) n++; return n; }));
  const pickPosuk = (k: number) => nums.getByLabel('Posuk ' + k, { exact: true }).click({ timeout: 30000 });

  // ---- The Style panel: a preview of the passage and of the tiles ----
  await t.getByRole('button', { name: /Hebrew tiles/ }).click();
  await picker.getByRole('button', { name: 'בראשית' }).click({ timeout: 30000 });
  await picker.getByLabel('Perek 1', { exact: true }).click();
  await pickPosuk(1);
  await expect(cards.nth(0).getByRole('button', { name: /Match the meanings/ })).toBeEnabled({ timeout: 30000 });
  await openStyle.click();
  await expect(style.locator('canvas')).toHaveCount(2);
  await expect.poll(async () => Math.min(...await inked())).toBeGreaterThan(50);
  await t.waitForTimeout(600);
  expect(await touching()).toEqual([]); expect(await clean()).toEqual([]);
  await shot(t, 'teacher-style-usual-look');
  const before = await inked();
  await style.getByLabel('Font', { exact: true }).selectOption('frank');
  await choose('Size', 'Extra large'); await choose('Color', 'Purple'); await style.getByRole('button', { name: 'Bold' }).click();
  await choose('Lines', 'Far apart'); await choose('Place', 'Middle');
  await expect.poll(async () => { const now = await inked(); return now[0] !== before[0] && now[1] !== before[1]; }).toBe(true);
  await t.waitForTimeout(400);
  expect(await touching()).toEqual([]); expect(await clean()).toEqual([]);
  await shot(t, 'teacher-style-changed-with-preview');
  await use();
  expect(await clean()).toEqual([]);
  await shot(t, 'teacher-style-chosen-mark-on-button');

  // ---- Three boards, each with its own look ----
  await picker.getByRole('button', { name: /Add to a list of boards/ }).click();
  await pickPosuk(1); await cards.nth(0).getByRole('button', { name: /Match the meanings/ }).click();
  await pickPosuk(3); await openStyle.click(); await style.getByRole('button', { name: /Usual look/ }).click(); await use();
  await picker.getByRole('button', { name: /Add to a list of boards/ }).click();
  await expect(picker.locator('.boards-src-chip')).toHaveCount(3);
  // One board of the list is changed. The others stay as they were.
  await picker.getByRole('button', { name: 'Style of board 2' }).click();
  await expect(style.locator('canvas')).toHaveCount(1);
  await expect(style.getByRole('group', { name: 'Lines', exact: true })).toHaveCount(0);
  await choose('Color', 'Blue'); await t.waitForTimeout(400);
  expect(await touching()).toEqual([]);
  await shot(t, 'teacher-style-of-one-board-on-the-list');
  await use();
  await picker.getByRole('button', { name: /Send to every student/ }).click();

  // ---- Both boys have the same look, inside the board, and nothing touches ----
  for (const p of [A, B]) {
    await expect.poll(async () => (await board(p))?.pages?.length, { timeout: 45000 }).toBe(3);
    const pages = (await board(p)).pages, words = (i: number) => pages[i].strokes.slice(1);
    for (const m of words(0)) expect([m.font, m.color, m.bold, m.size]).toEqual(['frank', '#7b1fa2', true, .08]);
    for (const m of words(2)) expect([m.font, m.color, m.bold]).toEqual(['david', '#1f2937', undefined]);
    expect(pages[1].act.style).toEqual({ font: 'frank', size: 'large', color: '#1d4ed8', bold: true });
    for (const i of [0, 2]) {
      const bad = await p.evaluate(list => {
        const pen = document.createElement('canvas').getContext('2d')!, w = 1000, h = 562.5, boxes = list.map((m: any) => {
          pen.font = (window as any).FTTAnnotate.textFontCss(m, m.size * w); const lines = m.text.split('\n');
          return { x: m.points[0].x * w, y: m.points[0].y * h, r: m.points[0].x * w + Math.max(...lines.map((l: string) => pen.measureText(l).width)), b: m.points[0].y * h + lines.length * m.size * w * 1.25 };
        }), out: string[] = [];
        boxes.forEach((a: any, i: number) => { if (a.x < 0 || a.r > w || a.b > h) out.push('off the board ' + JSON.stringify(a)); boxes.forEach((b: any, j: number) => { if (j > i && a.x < b.r && b.x < a.r && a.y < b.b - 1 && b.y < a.b - 1) out.push(i + ' touches ' + j); }); });
        return out;
      }, pages[i].strokes);
      expect(bad).toEqual([]);
    }
  }
  expect((await board(B)).pages.map((x: any) => [x.act, x.strokes.map((m: any) => m.text)])).toEqual((await board(A)).pages.map((x: any) => [x.act, x.strokes.map((m: any) => m.text)]));
  await A.waitForTimeout(1000);
  await shot(A, 'boy-A-large-purple-passage'); await shot(t, 'teacher-grid-with-styled-boards');
  const next = (p: Page) => p.locator('#myBoard').getByRole('button', { name: 'Next page' }).click();
  await next(A); await next(B); await A.waitForTimeout(800);
  await shot(A, 'boy-A-large-blue-tiles'); await shot(B, 'boy-B-large-blue-tiles-small-laptop');
  // Styled tiles still snap into their boxes.
  const now = await state(A, 1);
  await dragOn(A, '#myBoard', now.act, now.tiles[0], now.act.boxes[0].id);
  await expect.poll(async () => (await state(A, 1)).tiles.find(x => x.id === now.tiles[0].id)?.box, { timeout: 10000 }).toBe(now.act.boxes[0].id);

  // ---- What the whiteboard could do already: a boy picks the words and the usual text strip changes them ----
  await next(A);
  const words = (await state(A, 2)).strokes[1], r = (await canvasOf(A, '#myBoard').boundingBox())!;
  const spot = await A.evaluate(m => { const pen = document.createElement('canvas').getContext('2d')!; pen.font = (window as any).FTTAnnotate.textFontCss(m, m.size * 1000); return m.points[0].x + pen.measureText(m.text.split('\n')[0]).width / 2000; }, words);
  await A.mouse.click(r.x + spot * r.width, r.y + words.points[0].y * r.height + words.size * r.width * .6);
  const strip = A.getByRole('toolbar', { name: 'Text formatting' });
  await expect(strip).toBeVisible({ timeout: 10000 });
  await shot(A, 'boy-A-existing-text-strip');
  await strip.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect.poll(async () => (await state(A, 2)).strokes.some(m => m.bold && m.text === words.text)).toBe(true);
  expect((await state(B, 2)).strokes[1].bold, 'only his own board').toBeUndefined();

  // ---- The teacher's own whiteboard gets the same look, private, and the old page stays ----
  await t.getByRole('button', { name: /Hebrew tiles/ }).click();
  await pickPosuk(1);
  await openStyle.click(); await choose('Size', 'Large'); await choose('Color', 'Brown'); await use();
  await picker.getByRole('button', { name: 'On my whiteboard', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 45000 });
  const own = await t.evaluate(async () => (await (window as any).ClassPointerPdf.exportPieces()).map((x: any) => x.strokes.map((m: any) => [m.text, m.color, m.font]))) as string[][][];
  expect(own[0][0][0]).toBe('KEEP THIS');
  for (const m of own[1].slice(1)) expect(m.slice(1)).toEqual(['#795548', 'david']);
  expect(await t.evaluate(() => (window as any).ClassPointerPdf.isBoardShared())).toBe(false);
  await t.waitForTimeout(1500);
  await shot(t, 'teacher-own-whiteboard-large-brown');
  console.log('Pesukim came from: ' + source);
});
