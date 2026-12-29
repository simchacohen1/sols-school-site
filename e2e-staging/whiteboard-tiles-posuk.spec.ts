import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Student Whiteboards → 🔤 Hebrew tiles: pick pesukim or a Mishnah in grids. "Just show text" puts the words on the teacher's own
// whiteboard (private) or on every boy's board; an activity fills every board, and a small ✓ on the teacher's grid (never on a
// boy's page) shows who has it all right. Teacher + two FRESH fictional boys in this run's own class:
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

// The same for Bereishis 23: the pesukim that are checked below (the others are not used).
const PEREK_23: Record<number, string> = {
  1: 'וַיִּהְיוּ חַיֵּי שָׂרָה מֵאָה שָׁנָה וְעֶשְׂרִים שָׁנָה וְשֶׁבַע שָׁנִים שְׁנֵי חַיֵּי שָׂרָה׃',
  3: 'וַיָּקׇם אַבְרָהָם מֵעַל פְּנֵי מֵתוֹ וַיְדַבֵּר אֶל־בְּנֵי־חֵת לֵאמֹר׃',
  7: 'וַיָּקׇם אַבְרָהָם וַיִּשְׁתַּחוּ לְעַם־הָאָרֶץ לִבְנֵי־חֵת׃',
  17: 'וַיָּקׇם שְׂדֵה עֶפְרוֹן אֲשֶׁר בַּמַּכְפֵּלָה אֲשֶׁר לִפְנֵי מַמְרֵא הַשָּׂדֶה וְהַמְּעָרָה אֲשֶׁר־בּוֹ וְכׇל־הָעֵץ אֲשֶׁר בַּשָּׂדֶה אֲשֶׁר בְּכׇל־גְּבֻלוֹ סָבִיב׃',
  20: 'וַיָּקׇם הַשָּׂדֶה וְהַמְּעָרָה אֲשֶׁר־בּוֹ לְאַבְרָהָם לַאֲחֻזַּת־קָבֶר מֵאֵת בְּנֵי־חֵת׃{ס}',
};
const FALLBACK_23 = { he: Array.from({ length: 20 }, (_, i) => PEREK_23[i + 1] || PEREK_23[3]) };

// Letters only: vowel signs may be stored in a different order and still be the same word.
const letters = (s: string) => s.replace(/\u05be/g, ' ').replace(/[^\u05d0-\u05ea ]/g, '').replace(/ +/g, ' ').trim();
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
  // If the window does not close, say what happened to the clicks.
  await p.evaluate(() => { const w = window as any; w.__open = []; const at = Date.now(), log = (x: string) => w.__open.push((Date.now() - at) + ' ' + x);
    for (const k of ['pointerdown', 'pointerup', 'click', 'close', 'cancel']) document.addEventListener(k, e => { const n = e.target as HTMLElement; log(k + ' ' + n.tagName + ' ' + (n.getAttribute?.('aria-label') || n.textContent || '').trim().slice(0, 40)); }, true);
    window.addEventListener('error', e => log('error ' + e.message)); window.addEventListener('unhandledrejection', e => log('rejected ' + (e.reason?.message || e.reason)));
    new MutationObserver(list => { for (const m of list) { for (const n of m.addedNodes) if ((n as HTMLElement).tagName === 'DIALOG') log('dialog in: ' + (n.textContent || '').trim().slice(0, 60)); for (const n of m.removedNodes) if ((n as HTMLElement).tagName === 'DIALOG') log('dialog out'); } }).observe(document.body, { childList: true }); });
  await p.locator('dialog[aria-label="Please confirm"]').getByRole('button', { name: 'Open', exact: true }).click();
  try { await expect(p.locator('dialog.ftt-saved-dialog')).toHaveCount(0, { timeout: 45000 }); }
  catch (e) { console.log('OPEN: ' + JSON.stringify(await p.evaluate(() => ({ log: (window as any).__open, dialogs: [...document.querySelectorAll('dialog')].map(d => [d.open, d.getAttribute('aria-label'), (d.querySelector('.ftt-saved-status')?.textContent || '')]) })))); throw e; }
}
const placed = (b: Board) => Object.fromEntries((b?.tiles || []).map(t => [t.id, t.box]));

test('pesukim and Mishnayos as text on both sides; an activity in two clicks; ✓ only for the boy who has it all right, and only on the teacher’s page', async ({ browser }) => {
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
    await route.fulfill({ json: /23(\D|$)/.test(new URL(route.request().url()).pathname) ? FALLBACK_23 : FALLBACK, headers: { 'access-control-allow-origin': '*' } });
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

  const dialog = t.getByRole('dialog', { name: 'Hebrew word tiles' });
  const card = (name: RegExp) => dialog.locator('.boards-tiles-pick').getByRole('button', { name });
  const picker = dialog.locator('.boards-tiles-pick');
  const nums = picker.getByRole('group', { name: 'Posuk', exact: true });
  const openPicker = async () => { await t.getByRole('button', { name: /Hebrew tiles/ }).click(); await expect(dialog).toBeVisible(); };
  // The picker remembers the perek, so after the first time it opens straight on the pesukim.
  const pickPosuk = async (posuk: number) => {
    await openPicker();
    await nums.getByLabel('Posuk ' + posuk, { exact: true }).click({ timeout: 30000 });
    return t.evaluate(() => (window as any).ClassPointerSource.words([...document.querySelectorAll('.boards-src-word')].map(e => e.textContent).join(' ').replace(/־ /g, '־').replace(/\u05c3/g, ''))) as Promise<string[]>;
  };
  // Nothing in the window scrolls the window itself, and nothing of the page sits on top of it.
  const clean = () => dialog.locator('.boards-tiles-panel').evaluate(e => {
    const r = e.getBoundingClientRect(), bad: string[] = [];
    if (e.scrollHeight > e.clientHeight + 1) bad.push('scrolls ' + e.scrollHeight + '>' + e.clientHeight);
    if (r.top < 0 || r.bottom > innerHeight) bad.push('off screen');
    for (let x = r.left + 6; x < r.right - 4; x += 40) for (let y = r.top + 6; y < r.bottom - 4; y += 20) { const hit = document.elementFromPoint(x, y); if (!hit || !e.contains(hit)) bad.push(`${x},${y} ${(hit as HTMLElement)?.className || hit?.tagName}`); }
    return bad;
  });
  const pagesOf = async (p: Page) => { const b: any = await board(p); return (b?.pages || [b]).map((x: any) => (x?.strokes || []).filter((m: any) => m.tool === 'text').map((m: any) => m.text)) as string[][]; };
  const mine = () => t.evaluate(async () => (await (window as any).ClassPointerPdf.exportPieces()).map((x: any) => x.strokes.filter((m: any) => m.tool === 'text').map((m: any) => m.text))) as Promise<string[][]>;
  const arrived = (p: Page, label: string) => expect.poll(async () => (await board(p))?.activity?.instruction || '', { timeout: 45000 }).toContain(label);
  const mark = (i: number) => t.locator('.board-tile').filter({ has: t.locator('.board-name', { hasText: boys[i].name }) }).first();

  // ---- The grids: Chumash → perek → pesukim ----
  await openPicker();
  await expect(picker.getByRole('button', { name: 'בראשית' })).toBeVisible({ timeout: 30000 });
  await shot(t, 'teacher-pick-the-chumash');
  await picker.getByRole('button', { name: 'בראשית' }).click();
  await expect(picker.getByLabel('Perek 50', { exact: true })).toBeVisible();
  expect(await clean()).toEqual([]);
  await shot(t, 'teacher-perakim-grid');
  await picker.getByLabel('Perek 23', { exact: true }).click();
  await expect(nums.getByLabel('Posuk 1', { exact: true })).toBeVisible({ timeout: 30000 });
  await picker.getByRole('button', { name: /Back/ }).click();
  await picker.getByLabel('Perek 1', { exact: true }).click();
  await nums.getByLabel('Posuk 5', { exact: true }).click({ timeout: 30000 });
  await nums.getByLabel('Posuk 3', { exact: true }).click();
  await expect(picker.getByText('2 pesukim picked')).toBeVisible();
  await picker.getByRole('button', { name: /Clear/ }).click();
  await expect(nums.locator('[aria-pressed=true]')).toHaveCount(0);
  // A range, tapped from its end to its start.
  await picker.getByRole('button', { name: /Pick a range/ }).click();
  await nums.getByLabel('Posuk 5', { exact: true }).click(); await nums.getByLabel('Posuk 3', { exact: true }).click();
  await expect(picker.getByText('3 pesukim picked')).toBeVisible();
  expect(await clean()).toEqual([]);
  await shot(t, 'teacher-three-pesukim-picked');
  await expect(dialog.getByText(/Put it in order/)).toHaveCount(0);

  // ---- Just show text on my own whiteboard: private, and nothing that was on it changes ----
  const text = await t.evaluate(async () => { const w = window as any; const list = await w.ChazaraPesukimText?.loadPerek?.('Bereishis', 1, { sefariaName: 'Genesis' }); return list || null; }) as string[] | null;
  await picker.getByRole('button', { name: /On my whiteboard/ }).click();
  await expect(dialog).toBeHidden({ timeout: 45000 });
  await expect.poll(async () => (await mine()).length, { timeout: 20000 }).toBe(2);
  const own = await mine();
  expect(own[0]).toEqual(['KEEP THIS']);
  const shown = letters(own[1].slice(1).join(' '));
  expect(own[1][0]).toContain('בראשית');
  if (text) for (const n of [2, 3, 4]) expect(shown).toContain(letters(text[n]));
  const at = ['ויאמר', 'וירא', 'ויקרא'].map(w => shown.indexOf(w));
  expect(Math.min(...at)).toBeGreaterThanOrEqual(0);
  expect(at, 'in the order of the Chumash').toEqual([...at].sort((x, y) => x - y));
  expect(await t.evaluate(() => (window as any).ClassPointerPdf.isBoardShared())).toBe(false);
  await t.waitForTimeout(1500);
  await shot(t, 'teacher-own-whiteboard-just-show-text');
  await expect(A.getByText('בראשית פרק')).toHaveCount(0);
  await t.evaluate(() => (window as any).ClassPointerPdf.showPage(0)); await t.waitForTimeout(800);
  await shot(t, 'teacher-first-page-still-there');
  await t.getByRole('button', { name: /^Student Whiteboards/ }).click();
  for (const p of [A, B]) await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  for (const p of [A, B]) expect((await pagesOf(p)).flat(), 'nothing reached the boys').toEqual([]);

  // ---- Just show text on every boy's board: one board for each pasuk, in the order of the Chumash ----
  await openPicker();
  await nums.getByLabel('Posuk 5', { exact: true }).click({ timeout: 30000 }); await nums.getByLabel('Posuk 3', { exact: true }).click();
  await picker.getByRole('button', { name: /One board for each/ }).click();
  await picker.getByRole('button', { name: /Send to every student/ }).click();
  for (const p of [A, B]) await expect.poll(async () => (await pagesOf(p)).length, { timeout: 45000 }).toBe(2);
  const got = await pagesOf(A);
  expect(letters(got[0].join(' '))).toContain('ויאמר'); expect(letters(got[1].join(' '))).toContain('ויקרא');
  expect(await pagesOf(B)).toEqual(got);
  await A.waitForTimeout(1500);
  await shot(A, 'boy-A-just-show-text'); await shot(B, 'boy-B-just-show-text-small-laptop'); await shot(t, 'teacher-grid-just-show-text');

  // ---- A phrase of one pasuk, and a list of boards ----
  await pickPosuk(1);
  await picker.locator('.boards-src-word').nth(0).click(); await picker.locator('.boards-src-word').nth(2).click();
  await expect(picker.locator('.boards-src-word[aria-pressed=true]')).toHaveCount(3);
  await picker.getByRole('button', { name: /Add to a list/ }).click();
  await nums.getByLabel('Posuk 3', { exact: true }).click(); await picker.getByRole('button', { name: /Add to a list/ }).click();
  await expect(picker.locator('.boards-src-chip')).toHaveCount(2);
  expect(await clean()).toEqual([]);
  await shot(t, 'teacher-list-of-boards');
  await picker.getByRole('button', { name: /Send to every student/ }).click();
  await expect.poll(async () => (await pagesOf(A))[0].slice(1).join(' ').split(/\s+/).length, { timeout: 45000 }).toBe(3);

  // ---- A Mishnah ----
  await openPicker();
  await dialog.getByRole('button', { name: /Pick a Mishnah/ }).click();
  await expect(picker.getByRole('button', { name: 'ברכות', exact: true })).toBeVisible({ timeout: 30000 });
  expect(await clean()).toEqual([]);
  await shot(t, 'teacher-masechtos');
  await picker.getByRole('button', { name: 'ברכות', exact: true }).click();
  await picker.getByLabel('Perek 1', { exact: true }).click();
  await picker.getByLabel('Mishnah 1', { exact: true }).click({ timeout: 30000 });
  expect(await clean()).toEqual([]);
  await expect(picker.getByText(/Match the meanings|Find the shoresh/)).toHaveCount(0);
  await shot(t, 'teacher-mishnah-picked');
  await picker.getByRole('button', { name: /Send to every student/ }).click();
  await expect.poll(async () => letters((await pagesOf(A)).flat().join(' ')), { timeout: 45000 }).toContain('מאימתי');
  await A.waitForTimeout(1500);
  await shot(A, 'boy-A-mishnah');
  // Back to pesukim for the activities.
  await openPicker(); await dialog.getByRole('button', { name: /Pick a pasuk/ }).click();
  if (await picker.getByRole('button', { name: 'בראשית' }).isVisible().catch(() => false)) await picker.getByRole('button', { name: 'בראשית' }).click();
  await picker.getByLabel('Perek 1', { exact: true }).click({ timeout: 30000 });
  await expect(nums.getByLabel('Posuk 1', { exact: true })).toBeVisible({ timeout: 30000 });
  await dialog.locator('.boards-tiles-close').click();

  // ---- Find the shoresh ----
  const list = await pickPosuk(5);
  const shoresh = await t.evaluate(ws => { const w = window as any, f = w.ClassPointerPosuk.lookup(w.ShorashimBank, w.FTT_CHUMASH_VOCAB); return ws.map((x: string) => f.shoresh(x)); }, list) as string[];
  await expect(card(/Find the shoresh/)).toBeEnabled({ timeout: 30000 });
  expect(await clean()).toEqual([]);
  await shot(t, 'teacher-one-pasuk-and-its-activities');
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
  // Boy B switches two words of different shorashim: no ✓. No boy ever sees a ✓.
  const wrong = plan(await board(B), known), roots = shoresh.filter(Boolean), other = roots.findIndex(r => r !== roots[0]);
  [wrong[0][1], wrong[other][1]] = [wrong[other][1], wrong[0][1]];
  for (const [tile, box] of wrong) await drag(B, tile, box);
  await t.waitForTimeout(3000);
  await expect(mark(1)).not.toHaveClass(/all-right/);
  expect(await mark(0).locator('.board-name').evaluate(e => getComputedStyle(e, '::before').content)).toContain('✓');
  for (const p of [A, B]) await expect(p.locator('.all-right')).toHaveCount(0);
  expect(JSON.stringify(second)).not.toMatch(/answers/i);
  await shot(t, 'teacher-grid-shoresh-boy-A-right');
  // After a refresh his words are where he left them and the ✓ stays.
  await A.reload({ waitUntil: 'domcontentloaded' });
  await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 });
  await expect(mark(0)).toHaveClass(/all-right/, { timeout: 30000 });

  // ---- Match the meanings, with one word filled in by the teacher ----
  const third = await pickPosuk(1);
  const god = third.findIndex(w => w.includes('לֹהִים'));
  await dialog.locator('.boards-tiles-pick .boards-tiles-card').nth(0).getByRole('button', { name: /Check words/ }).click();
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

  // ---- Put it in order is no longer offered, but a board saved with it still opens and its words still move ----
  const old = await t.evaluate(() => { const w = window as any, P = w.ClassPointerPosuk; return P.make('order', P.rows('order', ['וַיֹּאמֶר', 'אֱלֹהִים', 'יְהִי', 'אוֹר']), w.ClassPointerTiles.LIMITS).activity; });
  await t.getByRole('button', { name: /Blank boards/ }).click();
  await A.reload({ waitUntil: 'domcontentloaded' });
  await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 });
  await expect.poll(async () => (await board(A))?.activity || null, { timeout: 45000 }).toBe(null);
  expect(await A.evaluate(activity => { const w = window as any; return w.ClassPointerBoards.importBoard({ version: 1, kind: 'student-board', strokes: [], images: [], text: null, activity, tiles: w.ClassPointerTiles.defaultState(activity) }); }, old)).toBe(true);
  const replay = await board(A);
  expect(replay.activity.boxes.map((x: any) => x.label)).toEqual(['1', '2', '3', '4']);
  for (const [tile, box] of plan(replay, ['וַיֹּאמֶר', 'אֱלֹהִים', 'יְהִי', 'אוֹר'])) await drag(A, tile, box);
  await shot(A, 'boy-A-old-put-in-order-board-still-works');

  // ---- Pasting and | splitting still work, with no ✓ (there is no right answer to check) ----
  await t.getByRole('button', { name: /Hebrew tiles/ }).click();
  await dialog.getByRole('button', { name: /Paste or type/ }).click();
  await dialog.getByLabel('Hebrew words').fill('ו|אמר|ו הלך');
  await dialog.getByText(/Already split into parts/).click();
  // The whole tab fits, and nothing of the page sits on top of the window.
  expect(await clean()).toEqual([]);
  await shot(t, 'teacher-paste-tab');
  await dialog.locator('.boards-tiles-paste > div').getByRole('button', { name: /Send to all boards/ }).first().click();
  await expect.poll(async () => (await board(B))?.activity?.tiles?.map((x: any) => x.text), { timeout: 45000 }).toEqual(['ו', 'אמר', 'ו', 'הלך']);
  await expect(t.locator('.board-tile.all-right')).toHaveCount(0);

  // ---- Bereishis 23: a word that means something else in one pasuk (שְׁנֵי said "two", the field's וַיָּקׇם said "and he got up") ----
  const inPerek23 = async (posuk: number) => {
    await openPicker(); await dialog.getByRole('button', { name: /Pick a pasuk/ }).click();
    if (!await picker.getByRole('button', { name: 'פרק כ״ג' }).isVisible().catch(() => false)) {
      await picker.getByRole('button', { name: 'בראשית' }).click({ timeout: 30000 });
      await picker.getByLabel('Perek 23', { exact: true }).click({ timeout: 30000 });
    }
    await nums.getByLabel('Posuk ' + posuk, { exact: true }).click({ timeout: 30000 });
    await expect(card(/Match the meanings/)).toBeEnabled({ timeout: 30000 });
  };
  const meaningsShown = async () => {
    await dialog.locator('.boards-tiles-pick .boards-tiles-card').nth(0).getByRole('button', { name: /Check words/ }).click();
    return dialog.locator('.boards-tiles-pick .boards-tiles-word').evaluateAll(all => all.map(e => ({ word: e.querySelector('span')!.textContent || '', label: e.querySelector('input')!.value })));
  };
  const said = (rows: { word: string; label: string }[], word: string) => rows.filter(x => letters(x.word) === word).map(x => x.label);
  for (const [posuk, word, label] of [[3, 'ויקם', 'and he got up'], [7, 'ויקם', 'and he got up'], [17, 'ויקם', ''], [20, 'ויקם', '']] as [number, string, string][]) {
    await inPerek23(posuk);
    const rows = await meaningsShown();
    expect(said(rows, word), 'Bereishis 23:' + posuk).toEqual([label]);
    if (posuk === 17) {
      expect(said(rows, 'העץ')).toEqual(['the trees']); expect(said(rows, 'גבלו')).toEqual(['its border']);
      await shot(t, 'teacher-perek-23-posuk-17-the-trees-and-its-border');
    }
    await dialog.locator('.boards-tiles-close').click();
  }
  await inPerek23(1);
  expect(said(await meaningsShown(), 'שני')).toEqual(['the years of']);
  await shot(t, 'teacher-perek-23-posuk-1-the-years-of');
  await dialog.locator('.boards-tiles-pick').getByRole('button', { name: /Send to all boards/ }).click();
  for (const x of [A, B]) await expect.poll(async () => (await board(x))?.activity?.boxes?.map((b: any) => b.label) || [], { timeout: 45000 }).toContain('the years of');
  const years = await board(A), box = years.activity.boxes.find((b: any) => b.label === 'the years of'), tile = years.activity.tiles.find((x: any) => letters(x.text) === 'שני');
  expect(years.activity.boxes.map((b: any) => b.label)).not.toContain('two');
  await drag(A, tile.id, box.id);
  await expect.poll(async () => (await board(A)).tiles.find(x => x.id === tile.id)?.box, { timeout: 15000 }).toBe(box.id);
  await shot(A, 'boy-A-perek-23-posuk-1');
  // Pasuk 17 sent as it is: the word is not on the boys' boards at all.
  await inPerek23(17); await card(/Match the meanings/).click();
  await expect.poll(async () => (await board(A))?.activity?.instruction || '', { timeout: 45000 }).toContain('י״ז');
  const field = (await board(A)).activity;
  expect(field.tiles.map((x: any) => letters(x.text))).not.toContain('ויקם');
  const fieldLabels = field.boxes.map((b: any) => b.label);
  for (const wrong of ['and he got up', 'the tree', 'his border']) expect(fieldLabels).not.toContain(wrong);
  for (const right of ['and all', 'the trees', 'its border']) expect(fieldLabels).toContain(right);
  await shot(A, 'boy-A-perek-23-posuk-17-the-trees-and-its-border');
  test.info().annotations.push({ type: 'pesukim', description: source });
  console.log('Pesukim came from: ' + source);
});
