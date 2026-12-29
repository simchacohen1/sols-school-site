import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// 🔤 Hebrew tiles from My Whiteboard: everything is prepared privately while two boys keep their own boards; only Send, after a yes,
// changes a boy's screen. A no keeps everything the teacher prepared. Then the mouse arrow for each tool on a boy's board.
// One boy uses a mouse, the other a touch screen.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="whiteboard-tiles-entry.spec.ts" -f students=5
const SITE = String(process.env.FTT_TILESENTRY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TILESENTRY_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_TILESENTRY_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_TILESENTRY_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_TILESENTRY_SHOTS || path.join('staging-results', 'tiles-entry-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_TILESENTRY_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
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

// The mouse arrow over a spot of the board (0 to 1), after the mouse really went there.
async function arrow(p: Page, x: number, y: number) {
  const r = (await p.locator('#myBoard .boards-focus canvas').first().boundingBox())!, X = r.x + x * r.width, Y = r.y + y * r.height;
  await p.mouse.move(X - 4, Y - 4); await p.mouse.move(X, Y); await p.waitForTimeout(150);
  return p.evaluate(([X, Y]) => getComputedStyle(document.elementFromPoint(X, Y)!).cursor, [X, Y]);
}
const tool = (p: Page, name: string) => p.locator(`#fttAnnotate .fa-tool[data-tool="${name}"]`);

// The buttons in the teacher's top rows do not touch each other, at this size and on a smaller laptop.
async function crowdedTop(p: Page) {
  const bad: string[] = [];
  for (const [width, height] of [[1366, 768], [1280, 720], [1024, 768]]) {
    await p.setViewportSize({ width, height }); await p.waitForTimeout(500);
    bad.push(...await p.evaluate(w => {
      const me = document.querySelector('#cpHebrewTiles')!, a = me.getBoundingClientRect(), out: string[] = [];
      if (a.right > innerWidth || a.width < 40) out.push(w + ': the button is not all on the screen');
      for (const e of document.querySelectorAll('button,a,select,input')) { if (e === me || me.contains(e)) continue; const b = e.getBoundingClientRect(); if (b.width && b.height && getComputedStyle(e).visibility !== 'hidden' && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(w + ': ' + (e.textContent || e.id).trim().slice(0, 40)); }
      return out;
    }, width));
  }
  await p.setViewportSize({ width: 1366, height: 768 }); await p.waitForTimeout(500);
  return bad;
}

test('prepared on My Whiteboard without touching a boy’s screen, sent only after a yes; the arrow follows the tool', async ({ browser }) => {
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
  // Opens Student Whiteboards and counts the Hebrew tiles buttons in that same instant, before any timer of the page.
  const openBoards = () => t.evaluate(() => { (document.querySelector('.cp-workspace-tab[data-workspace="whiteboards"]') as HTMLElement).click(); return [...document.querySelectorAll('button')].filter(b => /Hebrew tiles/.test(b.textContent || '') && b.getClientRects().length).length; });
  expect(await openBoards(), 'one Hebrew tiles button, the first time too').toBe(1);
  for (const p of [A, B]) await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);

  const dialog = t.getByRole('dialog', { name: 'Hebrew word tiles' }), picker = dialog.locator('.boards-tiles-pick'), practice = t.getByRole('dialog', { name: 'My practice board' });
  const nums = picker.getByRole('group', { name: 'Posuk', exact: true }), entry = t.locator('#cpHebrewTiles');
  const card = (name: RegExp) => picker.locator('.boards-tiles-card').filter({ has: t.getByRole('button', { name }) });
  const fitsScreen = () => dialog.locator('.boards-tiles-panel').evaluate(e => { const r = e.getBoundingClientRect(); return e.scrollHeight <= e.clientHeight + 1 && r.top >= 0 && r.bottom <= innerHeight; });
  const pasuk = async (n: number) => {
    await expect(dialog).toBeVisible();
    if (!await nums.count()) { await picker.getByRole('button', { name: 'בראשית' }).click({ timeout: 30000 }); await picker.getByLabel('Perek 23', { exact: true }).click(); }
    const one = nums.getByLabel('Posuk ' + n, { exact: true }); await expect(one).toBeVisible({ timeout: 30000 });
    for (const b of await nums.locator('button[aria-pressed=true]').all()) if (await b.getAttribute('aria-label') !== 'Posuk ' + n) await b.click();
    if (await one.getAttribute('aria-pressed') !== 'true') await one.click();
  };
  const spy = () => t.evaluate(() => { const w = window as any, P = w.ClassPointerPosuk, make = P.make; w.__made = []; w.ClassPointerPosuk.make = (...a: any[]) => { const m = make(...a); w.__made.push(m); return m; }; });
  await spy();
  // The page also makes boards just to count the words. The one that was really used carries its place in the sefer ("… · …").
  const lastMade = () => t.evaluate(() => (window as any).__made.filter((m: any) => m.activity?.instruction.includes(' · ')).at(-1)) as Promise<Made>;

  // ---- The boys already have an activity, and each has started it ----
  await expect(entry, 'the Student Whiteboards page keeps its own button').toBeHidden();
  await t.getByRole('button', { name: /Hebrew tiles/ }).click();
  await pasuk(13);
  await card(/Match the meanings/).getByRole('button', { name: /Match the meanings/ }).click();
  await expect(dialog).toBeHidden({ timeout: 30000 });
  for (const p of [A, B]) await expect.poll(async () => (await board(p))?.pages?.[0]?.act?.kind, { timeout: 45000 }).toBe('tiles');
  const first = await lastMade();
  for (const p of [A, B]) {
    const s = await state(p, 0), box = first.activity.boxes[0].id, id = (first.answers[box] as string[])[0], from = s.tiles.find(x => x.id === id)!;
    await drag(p, '#myBoard', from, await boxSpot(p, s.act, box));
    await expect.poll(async () => (await state(p, 0)).tiles.find(x => x.id === id)?.box, { timeout: 10000 }).toBe(box);
  }
  const work = async (p: Page) => JSON.stringify((await board(p))?.pages.map((x: any) => [x.act, x.tiles, x.strokes]));
  const mine = await Promise.all([A, B].map(work));
  await A.waitForTimeout(1500); await shot(A, 'boy-A-before-the-teacher-prepares');

  // ---- My Whiteboard: the new button. The boys go back to what they were doing, and then nothing about them changes. ----
  await tab('teach').click();
  await expect(entry).toBeVisible(); await expect(entry).toBeEnabled({ timeout: 30000 });
  await t.waitForTimeout(3000);
  const see = (p: Page) => p.evaluate(() => { const b = document.querySelector('#myBoard') as HTMLElement | null; return JSON.stringify({ url: location.href, board: !!b && b.getClientRects().length > 0, title: document.title }); });
  const before = await Promise.all([A, B].map(see)), away = await Promise.all([A, B].map(work));
  for (const p of [A, B]) await p.evaluate(() => { const w = window as any, X = w.ClassPointerBoards, f = X.fromTeacher; w.__got = []; X.fromTeacher = (m: any) => { if (/^board-/.test(String(m?.type))) w.__got.push(m.type + (m.on === undefined ? '' : ':' + m.on)); return f(m); }; });
  const undisturbed = async (when: string) => {
    expect(await Promise.all([A, B].map(see)), when + ': the boys see what they saw').toEqual(before);
    expect(await Promise.all([A, B].map(work)), when + ': their boards are as they were').toEqual(away);
    for (const p of [A, B]) expect((await p.evaluate(() => (window as any).__got) as string[]).filter(x => x !== 'board-mode:false'), when + ': no whiteboard message').toEqual([]);
    expect(await t.evaluate(() => (document.querySelector('#boardsView') as HTMLElement).hidden), when + ': Student Whiteboards is not open').toBe(true);
  };
  expect(await crowdedTop(t)).toEqual([]);
  await shot(t, 'teacher-hebrew-tiles-button-on-my-whiteboard');
  await entry.click(); await pasuk(17);
  await expect(picker.getByText(/only you see it until you send it/)).toBeVisible();
  expect(await fitsScreen()).toBe(true);
  await shot(t, 'teacher-picker-opened-from-my-whiteboard');
  await undisturbed('picker open');

  // ---- Try one activity: the private practice board ----
  await card(/Match the meanings/).getByRole('button', { name: /Match the meanings/ }).click();
  await expect(practice).toBeVisible(); await undisturbed('practice board open');
  await shot(t, 'teacher-private-practice-board');
  await practice.getByRole('button', { name: '✕' }).click();

  // ---- A list of two boards, one with its own look. Trying it, and a no at Send, keep it all as it was. ----
  await card(/Match the meanings/).getByRole('button', { name: /Add to list/ }).click();
  await pasuk(13); await picker.getByRole('button', { name: /Add to a list of boards/ }).click();
  const chips = picker.locator('.boards-src-chip'); await expect(chips).toHaveCount(2);
  await picker.getByRole('button', { name: 'Style of board 2' }).click();
  const style = dialog.getByRole('group', { name: 'Style', exact: true });
  await style.getByRole('group', { name: 'Color', exact: true }).getByRole('button', { name: 'Purple', exact: true }).click();
  await style.getByRole('button', { name: /Use this style/ }).click(); await expect(style).toHaveCount(0);
  const listed = () => chips.evaluateAll(all => all.map(x => x.querySelector('bdi')!.textContent + (x.querySelector('.changed') ? ' (styled)' : '')));
  const kept = await listed(); expect(kept).toHaveLength(2); expect(kept[1]).toContain('(styled)');
  await picker.getByRole('button', { name: /Try these boards/ }).click();
  await expect(practice).toBeVisible(); await expect(practice.getByText('Page 1 of 2')).toBeVisible();
  yes = false; asked.length = 0;
  await practice.getByRole('button', { name: /Send to students/ }).click();
  await expect.poll(() => asked.length).toBe(1); await t.waitForTimeout(2000);
  await expect(practice, 'a no leaves the practice board open').toBeVisible(); await undisturbed('list: after a no');
  await shot(t, 'teacher-said-no-and-the-boards-are-still-there');
  await practice.getByRole('button', { name: '✕' }).click();
  await expect(dialog).toBeVisible(); expect(await listed(), 'the list is kept').toEqual(kept);
  expect(await fitsScreen()).toBe(true); await shot(t, 'teacher-list-of-boards-kept');
  yes = true;

  // ---- Just the words, on the teacher's own whiteboard ----
  for (const c of [2, 1]) { await chips.first().getByRole('button', { name: '✕' }).click(); await expect(chips).toHaveCount(c - 1); }
  await pasuk(17);
  await picker.getByRole('button', { name: 'On my whiteboard', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 45000 });
  await t.waitForTimeout(1500); await undisturbed('words on my whiteboard');
  await shot(t, 'teacher-words-on-my-own-whiteboard-private');
  await shot(A, 'boy-A-undisturbed-while-the-teacher-prepares');

  // ---- The boys' own work was kept: going back to Student Whiteboards shows it again, untouched ----
  // The two Hebrew tiles buttons are never on the page together, not even while it changes over.
  expect(await openBoards(), 'one Hebrew tiles button at a time').toBe(1);
  for (const p of [A, B]) await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  await expect.poll(async () => JSON.stringify(await Promise.all([A, B].map(work))), { timeout: 30000, message: 'the work they had started is still there' }).toBe(JSON.stringify(mine));
  await shot(A, 'boy-A-his-work-is-still-there');
  await tab('teach').click(); await expect(entry).toBeEnabled({ timeout: 30000 }); await t.waitForTimeout(3000);
  for (const p of [A, B]) await p.evaluate(() => { (window as any).__got.length = 0; });

  // ---- Send: a no changes nothing, a yes opens the boards with a fresh copy ----
  await entry.click(); await pasuk(17); yes = false; asked.length = 0;
  await card(/Match the meanings/).getByRole('button', { name: /Send to students/ }).click();
  await expect.poll(() => asked.length).toBe(1); console.log('asked=' + asked[0].replace(/\n+/g, ' '));
  expect(asked[0]).toMatch(/every student/);
  await t.waitForTimeout(2000); await undisturbed('after a no');
  await expect(dialog, 'the window is still open').toBeVisible(); await expect(nums.getByLabel('Posuk 17', { exact: true })).toHaveAttribute('aria-pressed', 'true');
  yes = true;
  await card(/Match the meanings/).getByRole('button', { name: /Send to students/ }).click();
  await expect(dialog).toBeHidden({ timeout: 45000 });
  for (const p of [A, B]) await expect.poll(async () => JSON.stringify((await board(p))?.pages?.[0]?.act?.boxes), { timeout: 45000 }).toBe(JSON.stringify((await lastMade()).activity.boxes));
  expect(asked.length, 'asked once each time').toBe(2);
  for (const p of [A, B]) { await expect(p.locator('#myBoard .boards-bar')).toBeVisible(); expect((await state(p, 0)).tiles.every(x => !x.box)).toBe(true); expect(JSON.stringify(await board(p))).not.toMatch(/answers/); }
  const made = await lastMade();
  await t.waitForTimeout(1500); await shot(t, 'teacher-after-send-both-boards-open');

  // ---- The mouse arrow, boy A ----
  const tileAt = (await state(A, 0)).tiles[0], free = { x: .5, y: .92 };
  // Under the boxes, where no word is laid out. (Words can fill two rows, so a spot between them is not always empty.)
  const under = (at: { x: number; y: number }) => A.evaluate(at => { const w = window as any, T = w.ClassPointerTiles, f = w.ClassPointerBoards.exportBoard(), p = f.pages ? f.pages[0] : { act: f.activity, tiles: f.tiles }; return T.tileAt(p.act, p.tiles, at, 1249, 703)?.id || T.boxLayout(p.act).find((b: any) => Math.abs(at.x - b.x) <= b.w / 2 && Math.abs(at.y - b.y) <= b.h / 2)?.id || ''; }, at);
  expect(await under(free), 'an empty spot').toBe(''); expect(await under(tileAt), 'a word').toBe(tileAt.id);
  await tool(A, 'select').click();
  expect(await arrow(A, free.x, free.y), 'Select: a normal arrow').toBe('default');
  await shot(A, 'boy-A-select-is-a-normal-arrow');
  expect(await arrow(A, tileAt.x, tileAt.y), 'over a word: a hand').toBe('grab');
  for (const [name, want] of [['pen', 'crosshair'], ['highlight', 'crosshair'], ['shape', 'crosshair'], ['text', 'text'], ['eraser', 'cell'], ['pointer', 'default']]) { await tool(A, name).click(); expect(await arrow(A, free.x, free.y), name).toBe(want); }
  // The keyboard: the tool button is reached and pressed without a mouse.
  await tool(A, 'pen').focus(); await A.keyboard.press('Enter'); expect(await arrow(A, free.x, free.y), 'pen by keyboard').toBe('crosshair');
  await drag(A, '#myBoard', { x: .5, y: .92 }, { x: .56, y: .95 });
  await tool(A, 'select').focus(); await A.keyboard.press('Space');
  expect(await arrow(A, .53, .935), 'over his own line: move').toBe('move');
  const strokes = async () => (await board(A)).pages[0].strokes;
  await expect.poll(async () => (await strokes()).length).toBe(1); const drawn = JSON.stringify(await strokes());
  await drag(A, '#myBoard', { x: .53, y: .935 }, { x: .6, y: .935 });
  await expect.poll(async () => JSON.stringify(await strokes()), { message: 'select-drag still moves the line' }).not.toBe(drawn);
  // Words can still be dragged with Select, and the score is right.
  for (const b of made.activity.boxes) { const now = await state(A, 0), id = (made.answers[b.id] as string[]).find(x => !now.tiles.find(y => y.id === x)!.box)!;
    await drag(A, '#myBoard', now.tiles.find(x => x.id === id)!, await boxSpot(A, now.act, b.id)); await expect.poll(async () => (await state(A, 0)).tiles.find(x => x.id === id)?.box).toBe(b.id); }
  await A.locator('#myBoard').getByRole('button', { name: /Check answers/ }).click();
  await expect(A.locator('#myBoard .boards-check-note')).toHaveText(new RegExp('All ' + made.activity.boxes.length + ' right'), { timeout: 15000 });
  await shot(A, 'boy-A-meanings-all-right');
  // After a refresh the arrow is still right.
  await A.reload({ waitUntil: 'domcontentloaded' });
  await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 }); await tool(A, 'select').click();
  expect(await arrow(A, free.x, free.y), 'Select after a refresh').toBe('default');

  // ---- Boy B, touch: tools by tap, a word dragged with a finger ----
  await tool(B, 'text').tap(); await tool(B, 'select').tap();
  const sb = await state(B, 0), box = made.activity.boxes.at(-1).id, id = (made.answers[box] as string[])[0], from = sb.tiles.find(x => x.id === id)!, to = await boxSpot(B, sb.act, box);
  const r = (await B.locator('#myBoard .boards-focus canvas').first().boundingBox())!;
  const finger = await B.context().newCDPSession(B), at = (k: number) => [{ x: r.x + (from.x + (to.x - from.x) * k) * r.width, y: r.y + (from.y + (to.y - from.y) * k) * r.height }];
  await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (const k of [.2, .5, .8, 1]) { await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(k) }); await B.waitForTimeout(40); }
  await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await state(B, 0)).tiles.find(x => x.id === id)?.box, { timeout: 10000 }).toBe(box);
  await shot(B, 'boy-B-touch-screen');
  expect(await crowded(A, '#myBoard .boards-bar')).toEqual([]);
});
