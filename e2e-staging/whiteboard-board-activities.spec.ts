import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Student Whiteboards → 🔤 Hebrew tiles: a list of boards, each with its own activity. The teacher tries them on a private practice
// board, sends fresh copies, every boy checks his own answers, and only the teacher sees everyone's score.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="whiteboard-board-activities.spec.ts" -f students=5
const SITE = String(process.env.FTT_BOARDACT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_BOARDACT_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_BOARDACT_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_BOARDACT_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_BOARDACT_SHOTS || path.join('staging-results', 'board-activities-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_BOARDACT_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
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
async function put(p: Page, i: number, pairs: [string, string][]) {
  for (const [id, box] of pairs) {
    const now = await state(p, i);
    await dragOn(p, '#myBoard', now.act, now.tiles.find(t => t.id === id)!, box);
    await expect.poll(async () => (await state(p, i)).tiles.find(t => t.id === id)?.box, { timeout: 10000 }).toBe(box);
  }
}
type Made = { activity: any; answers: Record<string, string[]> };
// A right place for every word, worked out from the answers the teacher's page made (read on the teacher's page only).
function right(m: Made) { const used = new Set<string>(); return m.activity.boxes.map((b: any) => { const id = m.answers[b.id].find(x => !used.has(x))!; used.add(id); return [id, b.id]; }) as [string, string][]; }
// The same with two words of different answers switched.
function twoWrong(m: Made) {
  const list = right(m), other = list.findIndex(([id]) => !m.answers[list[0][1]].includes(id));
  expect(other).toBeGreaterThan(0);
  [list[0][0], list[other][0]] = [list[other][0], list[0][0]];
  return list;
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

test('a list of boards with their own activities: a private practice board, Check answers with a private score, and the teacher sees every score', async ({ browser }) => {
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
  const practice = t.getByRole('dialog', { name: 'My practice board' });
  const clean = () => dialog.locator('.boards-tiles-panel').evaluate(e => {
    const r = e.getBoundingClientRect(), bad: string[] = [];
    if (e.scrollHeight > e.clientHeight + 1) bad.push('scrolls ' + e.scrollHeight + '>' + e.clientHeight);
    if (r.top < 0 || r.bottom > innerHeight) bad.push('off screen');
    for (let x = r.left + 6; x < r.right - 4; x += 40) for (let y = r.top + 6; y < r.bottom - 4; y += 20) { const hit = document.elementFromPoint(x, y); if (!hit || !e.contains(hit)) bad.push(`${x},${y} ${(hit as HTMLElement)?.className || hit?.tagName}`); }
    return bad;
  });
  const label = (i: number) => t.locator('.board-tile .board-name').filter({ hasText: boys[i].name }).first();
  const mark = (i: number) => t.locator('.board-tile').filter({ has: t.locator('.board-name', { hasText: boys[i].name }) }).first();
  // What the teacher's page made (activity and answers), noted here so the test knows the right places. The boys' pages never have this.
  await t.evaluate(() => { const w = window as any, P = w.ClassPointerPosuk, make = P.make; w.__made = []; P.make = (...a: any[]) => { const m = make(...a); if (!m.error) w.__made.push(m); return m; }; });
  // The page also makes boards just to count the words. The one that was really used carries its place in the sefer ("… · …").
  const madeNow = () => t.evaluate(() => (window as any).__made.filter((m: any) => m.activity.instruction.includes(' · '))) as Promise<Made[]>;

  // ---- A list: meanings of one pasuk, shorashim of another, and a pasuk just to read ----
  await t.getByRole('button', { name: /Hebrew tiles/ }).click();
  await picker.getByRole('button', { name: 'בראשית' }).click({ timeout: 30000 });
  await picker.getByLabel('Perek 1', { exact: true }).click();
  await nums.getByLabel('Posuk 1', { exact: true }).click({ timeout: 30000 });
  await expect(cards.nth(0).getByRole('button', { name: /Match the meanings/ })).toBeEnabled({ timeout: 30000 });
  expect(await clean()).toEqual([]);
  await shot(t, 'teacher-one-pasuk-send-try-or-add-to-list');
  await cards.nth(0).getByRole('button', { name: /Add to list/ }).click();
  await nums.getByLabel('Posuk 5', { exact: true }).click();
  expect(await clean()).toEqual([]);
  await shot(t, 'teacher-second-board-for-the-list');
  await cards.nth(1).getByRole('button', { name: /Find the shoresh/ }).click();
  await nums.getByLabel('Posuk 3', { exact: true }).click();
  await picker.getByRole('button', { name: /Add to a list of boards/ }).click();
  await expect(picker.locator('.boards-src-chip')).toHaveCount(3);
  await shot(t, 'teacher-list-of-three-boards');

  // ---- The practice board: only on the teacher's page ----
  await picker.getByRole('button', { name: /Try these boards/ }).click();
  await expect(practice).toBeVisible();
  const [one, two] = await madeNow();
  const check = practice.getByRole('button', { name: /Check answers/ });
  await expect(check).toBeDisabled();
  const start = await t.evaluate(a => (window as any).ClassPointerTiles.defaultState(a), one.activity) as Tile[];
  await t.waitForTimeout(800);
  await shot(t, 'teacher-practice-board');
  for (const [id, box] of twoWrong(one)) await dragOn(t, '.boards-demo', one.activity, start.find(x => x.id === id)!, box);
  await expect(check).toBeEnabled();
  await check.click();
  const all = one.activity.boxes.length;
  await expect(practice.locator('.boards-check-note')).toHaveText(`${all - 2} of ${all} right`);
  expect(await crowded(t, '.boards-demo .boards-bar')).toEqual([]);
  await shot(t, 'teacher-practice-board-checked');
  await practice.getByRole('button', { name: 'Next page' }).click();
  await expect(check).toBeDisabled();
  for (const p of [A, B]) expect((await board(p))?.pages, 'nothing reached a boy').toBeUndefined();
  await expect(t.locator('.board-name', { hasText: /right|try|checked/ })).toHaveCount(0);

  // ---- Send: every boy gets a fresh copy of every board ----
  await practice.getByRole('button', { name: /Send to students/ }).click();
  await expect(practice).toBeHidden({ timeout: 30000 }); await expect(dialog).toBeHidden();
  for (const p of [A, B]) {
    await expect.poll(async () => (await board(p))?.pages?.length, { timeout: 45000 }).toBe(3);
    const pages = (await board(p)).pages;
    expect(pages[0].act).toEqual(one.activity); expect(pages[1].act).toEqual(two.activity); expect(pages[2].act).toBeUndefined();
    expect(pages[2].strokes.length).toBeGreaterThan(0);
    expect(pages[0].tiles.every((x: Tile) => !x.box), 'nothing filled in').toBe(true);
    expect(JSON.stringify(pages)).not.toMatch(/answers/i);
  }

  // ---- Boy A: Check answers, a private score, try again ----
  const go = A.locator('#myBoard').getByRole('button', { name: /Check answers/ }), note = A.locator('#myBoard .boards-check-note');
  await expect(go).toBeDisabled(); await expect(note).toHaveText('Fill every box, then check');
  await A.waitForTimeout(1000);
  await shot(A, 'boy-A-first-board');
  await put(A, 0, twoWrong(one));
  await expect(note).toHaveText('');
  await go.click();
  await expect(note).toHaveText(`${all - 2} of ${all} right`, { timeout: 15000 });
  await expect(go).toBeDisabled();
  expect(await crowded(A, '#myBoard .boards-bar')).toEqual([]);
  await shot(A, 'boy-A-checked-two-wrong');
  await expect(label(0)).toContainText(`1 of 2 checked · ${all - 2}/${all}`, { timeout: 15000 });
  await expect(label(1)).toHaveText(boys[1].name);
  await expect(B.locator('#myBoard .boards-check-note')).toHaveText('Fill every box, then check');
  await A.locator('#myBoard').getByRole('button', { name: /Try again/ }).click();
  await expect.poll(async () => (await state(A, 0)).tiles.filter(x => x.box).length).toBe(all - 2);
  await shot(A, 'boy-A-try-again-wrong-words-went-back-up');
  const left = await state(A, 0), taken = new Set(left.tiles.map(x => x.box).filter(Boolean)), used = new Set(left.tiles.filter(x => x.box).map(x => x.id));
  await put(A, 0, one.activity.boxes.filter((b: any) => !taken.has(b.id)).map((b: any) => { const id = one.answers[b.id].find(x => !used.has(x))!; used.add(id); return [id, b.id]; }));
  await go.click();
  await expect(note).toHaveText(`🎉 All ${all} right!`, { timeout: 15000 });
  await shot(A, 'boy-A-all-right');
  await expect(mark(0)).not.toHaveClass(/all-right/);
  // The second board has its own score.
  await A.locator('#myBoard').getByRole('button', { name: 'Next page' }).click();
  await expect(note).toHaveText('Fill every box, then check');
  await put(A, 1, right(two)); await go.click();
  await expect(note).toHaveText(/All \d+ right/, { timeout: 15000 });
  await expect(mark(0)).toHaveClass(/all-right/, { timeout: 15000 });
  await shot(t, 'teacher-grid-with-scores');
  await shot(B, 'boy-B-nothing-of-boy-A-small-laptop');
  expect(await crowded(B, '#myBoard .boards-bar')).toEqual([]);

  // ---- The teacher opens his board large: score, first try and tries of the board on the screen ----
  await mark(0).click();
  const large = t.locator('.board-score-large');
  await expect(large).toContainText('1 try');
  await t.locator('.boards-bar').getByRole('button', { name: 'Previous page' }).first().click();
  await expect(large).toHaveText(`${all} of ${all} right · 2 tries · first try ${all - 2} of ${all}`);
  // The drawing tools open beside the board. Once the page has made room for them, they cover no button of the board's bar, no tab and not the bottom bar.
  const toolsCover = async () => {
    const bar = await t.locator('#fttAnnotate .fa-bar').boundingBox(); if (!bar) return ['the drawing tools are not open'];
    const bad: string[] = [];
    for (const area of ['#boardsView .boards-bar button', '#fttAnnotate .fa-actions']) for (const b of await t.locator(area).all()) {
      if (!await b.isVisible()) continue; const r = await b.boundingBox(); if (!r) continue;
      if (r.x < bar.x + bar.width - 1 && bar.x < r.x + r.width - 1 && r.y < bar.y + bar.height - 1 && bar.y < r.y + r.height - 1) bad.push((await b.innerText()).trim().slice(0, 30) || area);
    }
    for (const name of [/^My Whiteboard/, /^Student Whiteboards/]) { const r = await t.getByRole('button', { name }).first().boundingBox(); if (r && r.x < bar.x + bar.width - 1 && bar.x < r.x + r.width - 1 && r.y < bar.y + bar.height - 1 && bar.y < r.y + r.height - 1) bad.push(String(name)); }
    return bad;
  };
  await expect.poll(toolsCover, { timeout: 6000, message: 'nothing is under the drawing tools when a board is open large' }).toEqual([]);
  await shot(t, 'teacher-boy-A-large-with-first-try');
  await t.getByRole('button', { name: /Back to gallery/ }).click();

  // ---- A refresh keeps his words and his score ----
  await A.reload({ waitUntil: 'domcontentloaded' });
  await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 });
  await expect(note).toHaveText(/All \d+ right/, { timeout: 30000 });
  await expect(mark(0)).toHaveClass(/all-right/, { timeout: 30000 });
  expect((await state(A, 0)).tiles.filter(x => x.box).length).toBe(all);

  // ---- A picture of the practice board on the teacher's own whiteboard: private, and nothing there is lost ----
  await t.getByRole('button', { name: /Hebrew tiles/ }).click();
  await nums.getByLabel('Posuk 1', { exact: true }).click({ timeout: 30000 });
  await cards.nth(0).getByRole('button', { name: /Try it/ }).click();
  await expect(practice).toBeVisible(); await t.waitForTimeout(500);
  await practice.getByRole('button', { name: /Pin a picture/ }).click();
  await expect(practice).toBeHidden({ timeout: 45000 }); await expect(dialog).toBeHidden();
  const own = await t.evaluate(async () => (await (window as any).ClassPointerPdf.exportPieces()).map((x: any) => x.strokes.map((m: any) => m.tool === 'picture' ? 'picture' : m.text))) as string[][];
  expect(own).toEqual([['KEEP THIS'], ['picture']]);
  expect(await t.evaluate(() => (window as any).ClassPointerPdf.isBoardShared())).toBe(false);
  await t.waitForTimeout(1500);
  await shot(t, 'teacher-picture-on-own-whiteboard');
  test.info().annotations.push({ type: 'pesukim', description: source });
  console.log('Pesukim came from: ' + source);
});
