import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Student Whiteboards → 🔤 Hebrew tiles: pick a posuk and an activity, every board fills in, and a small ✓ on the teacher's
// grid (never on a boy's page) shows who has it all right. Teacher + two FRESH fictional boys in this run's own class:
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="whiteboard-tiles-posuk.spec.ts" -f students=5
const SITE = String(process.env.FTT_TILESPOSUK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TILESPOSUK_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_TILESPOSUK_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_TILESPOSUK_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_TILESPOSUK_SHOTS || path.join('staging-results', 'tiles-posuk-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_TILESPOSUK_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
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

type Board = { activity: any; tiles: { id: string; x: number; y: number; box: string }[] };
const board = (p: Page) => p.evaluate(() => (window as any).ClassPointerBoards.exportBoard()) as Promise<Board>;

// Drags one word into a box with the mouse, the way a boy does.
async function drag(p: Page, tileId: string, boxId: string) {
  const at = await p.evaluate(({ tileId, boxId }) => {
    const b = (window as any).ClassPointerBoards.exportBoard();
    const canvas = [...document.querySelectorAll('#myBoard canvas, canvas')].find((c: any) => c.clientWidth > 300 && !c.className) as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect(), t = b.tiles.find((x: any) => x.id === tileId), box = (window as any).ClassPointerTiles.boxLayout(b.activity).find((x: any) => x.id === boxId);
    return { from: { x: r.x + t.x * r.width, y: r.y + t.y * r.height }, to: { x: r.x + box.x * r.width, y: r.y + box.y * r.height } };
  }, { tileId, boxId });
  await p.mouse.move(at.from.x, at.from.y); await p.mouse.down();
  await p.mouse.move((at.from.x + at.to.x) / 2, (at.from.y + at.to.y) / 2, { steps: 4 });
  await p.mouse.move(at.to.x, at.to.y, { steps: 4 }); await p.mouse.up();
  await expect.poll(async () => (await board(p)).tiles.find(t => t.id === tileId)?.box, { timeout: 10000 }).toBe(boxId);
}
// Which tile goes in which box, worked out here from what each box should hold (not from the page's own answers).
function plan(b: Board, wordsInBoxOrder: string[]) {
  const used = new Set<string>();
  return b.activity.boxes.map((box: any, i: number) => { const t = b.activity.tiles.find((x: any) => x.text === wordsInBoxOrder[i] && !used.has(x.id)); expect(t, 'a tile for ' + wordsInBoxOrder[i]).toBeTruthy(); used.add(t.id); return [t.id, box.id]; }) as [string, string][];
}

// The boy's own Save button. Gives back the name the page chose.
async function save(p: Page) {
  await p.locator('#myBoard .boards-bar').getByRole('button', { name: /Save/ }).click();
  const status = p.locator('dialog.ftt-saved-dialog .ftt-saved-status');
  await expect(status).toContainText('Saved as', { timeout: 60000 });
  const name = (/Saved as "([^"]+)"/.exec(await status.innerText()) || [])[1];
  await expect(p.locator('dialog.ftt-saved-dialog')).toHaveCount(0, { timeout: 15000 });
  return name;
}
// My files → Open → "it will replace what is on the whiteboard now" → Open.
async function reopen(p: Page, name: string) {
  await p.locator('#myBoard .boards-bar').getByRole('button', { name: /My files/ }).click();
  const row = p.locator('dialog.ftt-saved-dialog .ftt-saved-row').filter({ hasText: name });
  await expect(row).toHaveCount(1, { timeout: 45000 });
  await row.getByRole('button', { name: 'Open', exact: true }).click();
  await p.locator('dialog[aria-label="Please confirm"]').getByRole('button', { name: 'Open', exact: true }).click();
  await expect(p.locator('dialog.ftt-saved-dialog')).toHaveCount(0, { timeout: 45000 });
}
const placed = (b: Board) => Object.fromEntries((b?.tiles || []).map(t => [t.id, t.box]));

test('a posuk and an activity in two clicks; ✓ only for the boy who has it all right, and only on the teacher’s page', async ({ browser }) => {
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
  await t.getByRole('button', { name: /^Student Whiteboards/ }).click();
  for (const p of [A, B]) await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);

  const dialog = t.getByRole('dialog', { name: 'Hebrew word tiles' });
  const card = (name: RegExp) => dialog.locator('.boards-tiles-pick').getByRole('button', { name });
  const pickPosuk = async (perek: string, posuk: number) => {
    await t.getByRole('button', { name: /Hebrew tiles/ }).click();
    await expect(dialog.getByLabel('Posuk 1', { exact: true })).toBeVisible({ timeout: 30000 });
    await dialog.getByLabel('Chumash').selectOption('Bereishis'); await dialog.getByLabel('Perek').selectOption(perek);
    await dialog.getByLabel('Posuk ' + posuk, { exact: true }).click();
    return t.evaluate(() => (window as any).ClassPointerPosuk.words(document.querySelector('.boards-tiles-posuk')!.textContent)) as Promise<string[]>;
  };
  const arrived = (p: Page, label: string) => expect.poll(async () => (await board(p))?.activity?.instruction, { timeout: 45000 }).toBe(label);
  const mark = (i: number) => t.locator('.board-tile').filter({ has: t.locator('.board-name', { hasText: boys[i].name }) }).first();

  // ---- Put it in order ----
  await t.getByRole('button', { name: /Hebrew tiles/ }).click();
  await expect(dialog.getByLabel('Posuk 1', { exact: true })).toBeVisible({ timeout: 30000 });
  await expect(card(/Put it in order/)).toBeDisabled();
  await expect(dialog.getByText(/Who said/)).toHaveCount(0);
  await shot(t, 'teacher-window-opens-on-the-pesukim');
  await dialog.getByRole('button', { name: 'Close' }).or(dialog.locator('.boards-tiles-close')).first().click();
  const words = await pickPosuk('1', 3);
  expect(words.length).toBe(6);
  await expect(card(/Find the shoresh/)).toBeEnabled();
  const fits = await dialog.locator('.boards-tiles-panel').evaluate(e => e.scrollHeight <= e.clientHeight + 1);
  expect(fits, 'the window fits at 1366x768 without scrolling').toBe(true);
  await shot(t, 'teacher-posuk-picked-three-activities');
  await card(/Put it in order/).click();
  for (const p of [A, B]) await arrived(p, 'Put the words in order');
  const first = await board(A);
  expect(first.activity.boxes.map((b: any) => b.label)).toEqual(['1', '2', '3', '4', '5', '6']);
  expect(first.activity.tiles.map((x: any) => x.text)).not.toEqual(words);
  expect(JSON.stringify(first)).not.toMatch(/answers/i);
  await shot(A, 'boy-A-words-mixed-up-numbered-boxes');

  const steps = plan(first, words);
  for (const [tile, box] of steps.slice(0, -1)) await drag(A, tile, box);
  await expect(mark(0)).not.toHaveClass(/all-right/);
  await drag(A, ...steps[steps.length - 1]);
  await expect(mark(0)).toHaveClass(/all-right/, { timeout: 15000 });
  // Boy B fills every box, but with two words switched: no ✓.
  const b = plan(await board(B), words); [b[0][1], b[1][1]] = [b[1][1], b[0][1]];
  for (const [tile, box] of b) await drag(B, tile, box);
  await t.waitForTimeout(3000);
  await expect(mark(1)).not.toHaveClass(/all-right/);
  expect(await mark(0).locator('.board-name').evaluate(e => getComputedStyle(e, '::before').content)).toContain('✓');
  await shot(t, 'teacher-grid-check-only-on-boy-A');
  for (const p of [A, B]) await expect(p.locator('.all-right')).toHaveCount(0);
  await shot(A, 'boy-A-all-right-but-sees-no-check');
  // A word pulled out again: the ✓ goes away.
  await A.reload({ waitUntil: 'domcontentloaded' });
  await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 });
  await expect(mark(0)).toHaveClass(/all-right/, { timeout: 30000 });

  // ---- Find the shoresh ----
  const list = await pickPosuk('1', 5);
  const shoresh = await t.evaluate(ws => { const w = window as any, f = w.ClassPointerPosuk.lookup(w.ShorashimBank, w.FTT_CHUMASH_VOCAB); return ws.map((x: string) => f.shoresh(x)); }, list) as string[];
  await card(/Find the shoresh/).click();
  for (const p of [A, B]) await arrived(p, 'Drag each word to its shoresh');
  const known = list.filter((_, i) => shoresh[i]);
  const second = await board(A);
  expect(second.activity.boxes.map((x: any) => x.label)).toEqual(shoresh.filter(Boolean));
  expect(second.activity.boxes.map((x: any) => x.label)).toContain('קרא');
  await expect(mark(0)).not.toHaveClass(/all-right/);
  await shot(A, 'boy-A-find-the-shoresh');
  for (const [tile, box] of plan(second, known)) await drag(A, tile, box);
  await expect(mark(0)).toHaveClass(/all-right/, { timeout: 15000 });
  await shot(t, 'teacher-grid-shoresh-boy-A-right');

  // ---- Match the meanings, with one word filled in by the teacher ----
  const third = await pickPosuk('1', 1);
  const god = third.findIndex(w => w.includes('לֹהִים'));
  await dialog.locator('.boards-tiles-pick .boards-tiles-card').nth(1).getByRole('button', { name: /Check words/ }).click();
  await dialog.locator('.boards-tiles-pick .boards-tiles-word input').nth(god).fill('Hashem');
  await shot(t, 'teacher-check-words-fill-in-a-meaning');
  await dialog.locator('.boards-tiles-pick').getByRole('button', { name: /Send to all boards/ }).click();
  for (const p of [A, B]) await arrived(p, 'Drag each word to its meaning');
  const labels = (await board(B)).activity.boxes.map((x: any) => x.label);
  expect(labels).toContain('Hashem'); expect(labels).toContain('in the beginning');
  await shot(B, 'boy-B-match-the-meanings-small-laptop');

  // ---- Saving and reopening: the words, the boxes and where each word was all come back ----
  const meanings = await t.evaluate(ws => { const w = window as any, f = w.ClassPointerPosuk.lookup(w.ShorashimBank, w.FTT_CHUMASH_VOCAB); return ws.map((x: string) => f.meaning(x)); }, third) as string[];
  for (const [tile, box] of plan(await board(A), third.filter((_, i) => i === god || meanings[i]))) await drag(A, tile, box);
  await expect(mark(0)).toHaveClass(/all-right/, { timeout: 15000 });
  const kept = await board(A), name = await save(A);
  expect(name).toBeTruthy();
  // Opened while the teacher's tiles are still up: nothing moves, and the teacher's ✓ stays.
  await reopen(A, name);
  expect(placed(await board(A))).toEqual(placed(kept));
  await t.waitForTimeout(3000);
  await expect(mark(0)).toHaveClass(/all-right/);
  // The teacher blanks the boards and the boy loads the page again: his saved file still has everything.
  await t.getByRole('button', { name: /Blank boards/ }).click();
  await expect.poll(async () => (await board(A))?.activity || null, { timeout: 45000 }).toBe(null);
  await A.waitForTimeout(8000); // time for the automatic save, which must not write the blank board over the saved file
  await A.reload({ waitUntil: 'domcontentloaded' });
  await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 });
  expect((await board(A))?.activity || null).toBe(null);
  await shot(A, 'boy-A-blank-board-before-reopening');
  await reopen(A, name);
  const back = await board(A);
  expect(back.activity.tiles).toEqual(kept.activity.tiles);
  expect(back.activity.boxes).toEqual(kept.activity.boxes);
  expect(back.activity.instruction).toBe(kept.activity.instruction);
  expect(placed(back)).toEqual(placed(kept));
  expect(JSON.stringify(back)).not.toMatch(/answers/i);
  await expect(A.locator('.all-right')).toHaveCount(0);
  await shot(A, 'boy-A-saved-board-reopened');

  // ---- A long posuk (1:29) still fits: every word goes into its box, with no word on top of another ----
  const long = await pickPosuk('1', 29);
  await card(/Put it in order/).click();
  await expect.poll(async () => (await board(A))?.activity?.tiles?.length, { timeout: 45000 }).toBe(long.length);
  await shot(A, 'boy-A-long-posuk-start');
  for (const [tile, box] of plan(await board(A), long)) await drag(A, tile, box);
  await expect(mark(0)).toHaveClass(/all-right/, { timeout: 15000 });
  await shot(A, 'boy-A-long-posuk-done');

  // ---- Pasting and | splitting still work, with no ✓ (there is no right answer to check) ----
  await t.getByRole('button', { name: /Hebrew tiles/ }).click();
  await dialog.getByRole('button', { name: /Paste or type/ }).click();
  await dialog.getByLabel('Hebrew words').fill('ו|אמר|ו הלך');
  await dialog.getByText(/Already split into parts/).click();
  // The whole tab fits, and nothing of the page sits on top of the window.
  const over = await dialog.locator('.boards-tiles-panel').evaluate(e => {
    const r = e.getBoundingClientRect(), bad: string[] = [];
    if (e.scrollHeight > e.clientHeight + 1) bad.push('scrolls');
    for (let x = r.left + 6; x < r.right - 4; x += 40) for (let y = r.top + 6; y < r.bottom - 4; y += 20) { const hit = document.elementFromPoint(x, y); if (!hit || !e.contains(hit)) bad.push(`${x},${y} ${(hit as HTMLElement)?.className || hit?.tagName}`); }
    return bad;
  });
  expect(over).toEqual([]);
  await shot(t, 'teacher-paste-tab');
  await dialog.locator('.boards-tiles-paste > div').getByRole('button', { name: /Send to all boards/ }).first().click();
  await expect.poll(async () => (await board(B))?.activity?.tiles?.map((x: any) => x.text), { timeout: 45000 }).toEqual(['ו', 'אמר', 'ו', 'הלך']);
  await expect(t.locator('.board-tile.all-right')).toHaveCount(0);
  test.info().annotations.push({ type: 'pesukim', description: source });
  console.log('Pesukim came from: ' + source);
});
