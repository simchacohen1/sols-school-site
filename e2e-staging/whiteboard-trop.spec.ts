import { branchBuild } from './branch-build';
import { facesOf, madeWith, tilesWindow } from './tiles-window';
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// 🔤 Hebrew tiles → 🎨 Style → Show trop, signed in: off is exactly the plain board, every color, My Whiteboard with zoom and full screen,
// two boys with their own copies, Check answers, and a saved board opened again.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="whiteboard-trop.spec.ts" -f students=5
const SITE = String(process.env.FTT_TROP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TROP_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_TROP_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_TROP_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_TROP_SHOTS || path.join('staging-results', 'trop-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_TROP_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
test.setTimeout(900000);
test.use({ actionTimeout: 30000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// Used only when the pesukim site refuses the test machine.
const TEXT: string[] = JSON.parse(fs.readFileSync(path.resolve('tests/fixtures/bereishis-24-1-3-trop.json'), 'utf8')).he;
const MARK = /[\u0591-\u05af]/;
const COLORS = { Black: '#1f2937', Blue: '#1d4ed8', Purple: '#7b1fa2', Brown: '#795548' };

type Tile = { id: string; x: number; y: number; box: string };
type Made = { activity: any; answers: Record<string, string[]> };
// One board alone is saved without a list of pages.
const board = (p: Page) => p.evaluate(() => { const f = (window as any).ClassPointerBoards.exportBoard(); return !f || f.pages ? f : { ...f, pages: [{ act: f.activity, tiles: f.tiles || [], strokes: f.strokes || [] }] }; }) as Promise<any>;
const state = async (p: Page, i = 0) => (await board(p))?.pages?.[i] as { act: any; tiles: Tile[] };
const boxSpot = (p: Page, act: any, id: string) => p.evaluate(({ act, id }) => { const b = (window as any).ClassPointerTiles.boxLayout(act).find((x: any) => x.id === id); return { x: b.x, y: b.y + b.h * .2 }; }, { act, id });
async function put(p: Page, pairs: [string, string][]) {
  for (const [id, box] of pairs) {
    const now = await state(p), from = now.tiles.find(x => x.id === id)!, to = await boxSpot(p, now.act, box), r = (await p.locator('#myBoard .boards-focus canvas').first().boundingBox())!;
    await p.mouse.move(r.x + from.x * r.width, r.y + from.y * r.height); await p.mouse.down();
    await p.mouse.move(r.x + (from.x + to.x) / 2 * r.width, r.y + (from.y + to.y) / 2 * r.height, { steps: 4 });
    await p.mouse.move(r.x + to.x * r.width, r.y + to.y * r.height, { steps: 4 }); await p.mouse.up();
    await expect.poll(async () => (await state(p)).tiles.find(x => x.id === id)?.box, { timeout: 10000 }).toBe(box);
  }
}
const right = (m: Made) => { const used = new Set<string>(); return m.activity.boxes.map((b: any) => { const id = m.answers[b.id].find(x => !used.has(x))!; used.add(id); return [id, b.id]; }) as [string, string][]; };
const twoWrong = (m: Made) => { const list = right(m), other = list.findIndex(([id]) => !m.answers[list[0][1]].includes(id)); expect(other).toBeGreaterThan(0); [list[0][0], list[other][0]] = [list[other][0], list[0][0]]; return list; };

// How many dots of this color, in any strength (small marks have only soft edges), are on a part of the page. It is read from a real
// picture of the screen, in an empty page of its own. Blue is also the color of the tiles' outlines, so boards are checked in purple.
async function dots(reader: Page, target: { screenshot: () => Promise<Buffer> }, color: string) {
  const data = (await target.screenshot()).toString('base64');
  return reader.evaluate(async ({ data, color }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d')!; x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0;
    const look = (r: number, g: number, b: number) => { const top = Math.max(r, g, b), chroma = top - Math.min(r, g, b); return { chroma, hue: !chroma ? 0 : 60 * (top === r ? ((g - b) / chroma + 6) % 6 : top === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4) }; };
    const want = look(...[1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)) as [number, number, number]);
    for (let i = 0; i < d.length; i += 4) { const got = look(d[i], d[i + 1], d[i + 2]), off = Math.abs(got.hue - want.hue); if (got.chroma > want.chroma / 2 && Math.min(off, 360 - off) < 20) n++; }
    return n;
  }, { data, color });
}

test('Show nekudos and Show trop: both on at first, off is the plain board, every color, zoom and full screen, two boys with their own copies, and a saved board opened again', async ({ browser: plain }) => {
  const browser = await branchBuild(plain, SITE) as Browser;
  const mk = async (w = 1366, h = 768) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx);
    // A preview address is not in the staging bucket's CORS list: only the headers are added.
    await ctx.route(/firebasestorage\.googleapis\.com/, async route => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      try { const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), ...cors } }); } catch (_) { await route.abort().catch(() => undefined); }
    });
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const fontsOf = (p: Page) => { const got: string[] = []; p.on('request', r => { if (/NotoSerifHebrew/.test(r.url())) got.push(r.url()); }); return got; };
  const reader = await (await plain.newContext()).newPage(); contexts.push(reader.context());
  const t = await mk(); let source = 'the real pesukim';
  await t.route(/www\.sefaria\.org\/api\/texts\//, async route => {
    try { const r = await route.fetch({ timeout: 15000 }); const body = await r.json(); if (Array.isArray(body.he) && body.he.length) { await route.fulfill({ response: r, json: body }); return; } } catch (_) { /* refused */ }
    source = 'the test file'; await route.fulfill({ json: { he: TEXT }, headers: { 'access-control-allow-origin': '*' } });
  });
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);
  const A = await mk(), B = await mk(1280, 720), aFonts = fontsOf(A);
  await Promise.all([A, B].map(async (p, i) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await p.locator('#studentNameInput').fill(boys[i].name); await p.locator('#classPinInput').fill(boys[i].passcode); await p.locator('#studentSignInBtn').click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  }));
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(2);

  const W = tilesWindow(t), { dialog, picker } = W, entry = t.locator('#cpHebrewTiles');
  const style = dialog.getByRole('group', { name: 'Style', exact: true }), toggle = style.getByRole('button', { name: /Show trop/ });
  const open = async (...pesukim: number[]) => { if (!await dialog.isVisible()) { if (await entry.isVisible()) { await expect(entry).toBeEnabled({ timeout: 60000 }); await entry.click(); } else await W.open(); } await W.perek(24); await W.tap(...pesukim); };
  const openStyle = async () => { await picker.getByRole('button', { name: /^🎨 Style/ }).click(); await expect(style).toBeVisible(); };
  const use = async () => { await style.getByRole('button', { name: /Use this style/ }).click(); await expect(style).toHaveCount(0); };
  const pressColor = async (name: string) => { const b = style.getByRole('group', { name: 'Trop color' }).getByRole('button', { name, exact: true }); await b.click(); await expect(b).toHaveAttribute('aria-pressed', 'true'); };
  const setTrop = async (on: boolean, color = 'Same as text') => { await openStyle(); if ((await toggle.getAttribute('aria-pressed') === 'true') !== on) await toggle.click(); await expect(toggle).toHaveAttribute('aria-pressed', String(on), { timeout: 30000 }); if (on) await pressColor(color); await use(); };
  const above = () => W.side.locator('.boards-src-text').innerText();
  const bare = (s: string) => s.normalize('NFD').replace(/[\u0591-\u05af\u05bd\u05c0]/g, '').normalize('NFC');
  await t.evaluate(() => { const w = window as any, P = w.ClassPointerPosuk; if (!P) return; const make = P.make; w.__made = []; P.make = (...a: any[]) => { const m = make(...a); w.__made.push(m); return m; }; });

  // ---- As it opens: nekudos and trop, both with a check. Then trop off (tilesWindow takes the check away) ----
  const fresh = tilesWindow(t, { trop: true }), NEKUDA = /[\u05b0-\u05bc\u05c1\u05c2\u05c7]/;
  if (!await dialog.isVisible()) { if (await entry.isVisible()) { await expect(entry).toBeEnabled({ timeout: 60000 }); await entry.click(); } else await W.open(); }
  await fresh.perek(24); await fresh.tap(1); await expect(W.showNekudos).toBeChecked(); await expect(W.showTrop).toBeChecked(); await expect.poll(above, { timeout: 30000 }).toMatch(MARK); expect(await above()).toMatch(NEKUDA);
  expect(await W.clean()).toEqual([]); await shot(t, 'teacher-first-look-both-on');
  await open(1); await W.activity('meaning');
  await t.evaluate(() => { const w = window as any; if (w.__made) return; const P = w.ClassPointerPosuk, make = P.make; w.__made = []; P.make = (...a: any[]) => { const m = make(...a); w.__made.push(m); return m; }; });
  const off = await W.preview(), offAbove = await above();
  expect(off.words.join('') + offAbove).not.toMatch(MARK); expect(await W.clean()).toEqual([]);
  await shot(t, 'teacher-trop-off');

  // ---- Every color in Style, then the preview: the same words, boxes and order ----
  await openStyle(); await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click(); await expect(toggle).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 });
  await t.waitForTimeout(600); expect(await W.clean()).toEqual([]); await shot(t, 'teacher-style-same-as-text');
  const sample = style.locator('canvas').last(), without: Record<string, number> = {};
  for (const [name, color] of Object.entries(COLORS)) without[name] = await dots(reader, sample, color);
  for (const [name, color] of Object.entries(COLORS)) {
    await pressColor(name);
    if (name !== 'Black') await expect.poll(() => dots(reader, sample, color), { timeout: 15000, message: name + ' trop shows' }).toBeGreaterThan(without[name] + 10);
    expect(await W.clean(), name).toEqual([]); await shot(t, 'teacher-style-' + name.toLowerCase());
  }
  await use();
  const on = await W.preview(); expect(on.words.join('')).toMatch(MARK); expect(on.words.map(bare)).toEqual(off.words.map(bare)); expect(on.boxes).toEqual(off.boxes);
  expect(await above()).toMatch(MARK); expect(bare(await above())).toBe(bare(offAbove));

  // ---- All the words of 24:1-3, in every color: no letter or nekuda moves ----
  const still = await t.evaluate(async colors => {
    const w = window as any, X = w.ChazaraPesukimText, T = w.ClassPointerTiles, bad: string[] = [];
    for (const c of [undefined, ...colors]) if (!await T.loadTrop({ trop: true, tropColor: c })) return { words: 0, bad: ['a font did not load'] };
    const words = ((await X.loadPerekTrop('Bereishis', 24)) as string[]).slice(0, 3).flatMap(x => T.sourceWords(x)) as string[];
    const cv = document.createElement('canvas'); cv.width = 700; cv.height = 220; const x = cv.getContext('2d', { willReadFrequently: true })!;
    const draw = (family: string, word: string, px: number) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 700, 220); x.fillStyle = '#000'; x.direction = 'rtl'; x.textAlign = 'right'; x.font = `400 ${px}px ${family}`; x.fillText(word, 660, 130); return { d: x.getImageData(0, 0, 700, 220).data, wide: x.measureText(word).width }; };
    for (const px of [24, 60]) for (const word of words) {
      const none = draw('"FTT Trop"', X.dropTrop(word), px), same = draw('"FTT Trop"', word, px); let lost = 0;
      for (let i = 0; i < none.d.length; i += 4) if (same.d[i] - none.d[i] > 60) lost++;
      if (lost || Math.abs(none.wide - same.wide) > .01) bad.push(`same ${lost} ${word} ${px}`);
      // The mark itself and one dot around it: its soft edge is drawn a little differently in a color. Everywhere else, letters and
      // nekudos must be the picture without trop.
      const rim = new Uint8Array(700 * 220);
      for (let i = 0; i < none.d.length; i += 4) if (Math.abs(same.d[i] - none.d[i]) > 20) for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) rim[i / 4 + dy * 700 + dx] = 1;
      for (const color of colors) {
        const now = draw(T.tropFamily({ trop: true, tropColor: color }), word, px); let moved = 0;
        for (let i = 0; i < none.d.length; i += 4) if (!rim[i / 4] && Math.max(...[0, 1, 2].map(k => Math.abs(now.d[i + k] - none.d[i + k]))) > 60) moved++;
        if (moved || Math.abs(none.wide - now.wide) > .01) bad.push(`${color} ${moved} ${word} ${px}`);
      }
    }
    return { words: words.length, bad };
  }, Object.values(COLORS));
  expect(still.bad).toEqual([]); expect(still.words).toBe(41);

  // ---- My Whiteboard: Show Text of three pesukim, then tiles, with zoom and full screen. No boy gets anything ----
  const page = t.locator('#pdfContent'), act = (id: string) => t.locator(`#fttAnnotate [data-action="${id}"]`).first();
  await open(1, 2, 3); await W.activity('text'); await setTrop(true, 'Brown'); expect(await W.clean()).toEqual([]); await shot(t, 'teacher-preview-three-pesukim-brown');
  await W.to('mine'); await W.next.click(); await expect(dialog).toBeHidden({ timeout: 45000 }); await t.waitForTimeout(1500);
  expect(await dots(reader, page, COLORS.Brown)).toBeGreaterThan(20); await shot(t, 'teacher-my-whiteboard-show-text-brown');
  await open(1); await W.activity('meaning'); await setTrop(true, 'Purple'); await W.to('mine'); await W.next.click(); await expect(dialog).toBeHidden({ timeout: 45000 });
  const live = () => t.evaluate(() => { const on = (window as any).ClassPointerPdf.liveActivity(); return on ? { act: on.state.act, tiles: on.state.tiles, answers: on.state.answers } : null; }) as Promise<any>;
  await expect.poll(async () => !!(await live()), { timeout: 20000 }).toBe(true); expect((await live()).act.style).toMatchObject({ trop: true, tropColor: COLORS.Purple });
  const onMine = (x: number, y: number) => t.evaluate(([x, y]) => { const w = window as any, id = w.ClassPointerPdf.liveActivity().id, [a, b] = w.ClassPointerBridge.highlights().find((s: any) => s.id === id).points, r = document.querySelector('#pdfContent')!.getBoundingClientRect(); return { x: r.left + (a.x + (b.x - a.x) * x) * r.width, y: r.top + (a.y + (b.y - a.y) * y) * r.height }; }, [x, y]);
  // Can this place be pressed right now (on the screen, with nothing over it)?
  const free = (p: { x: number; y: number }) => t.evaluate(p => { const e = document.elementFromPoint(p.x, p.y); return !!e && document.querySelector('#pdfContent')!.contains(e); }, p);
  // Moves one word whose place and right box are both on the screen; every other word stays exactly where it was.
  const moveOne = async (what: string) => {
    const s = await live(); let pick: any = null;
    for (const b of s.act.boxes) { if (s.tiles.some((x: Tile) => x.box === b.id)) continue; const id = s.answers[b.id].find((x: string) => !s.tiles.find((y: Tile) => y.id === x).box); if (!id) continue; const tile = s.tiles.find((x: Tile) => x.id === id), spot = await boxSpot(t, s.act, b.id), from = await onMine(tile.x, tile.y), to = await onMine(spot.x, spot.y - .02); if (await free(from) && await free(to)) { pick = { id, box: b.id, from, to }; break; } }
    expect(pick, what + ': a word and its box are on the screen').toBeTruthy();
    await expect.poll(async () => { await t.mouse.move(pick.from.x + 1, pick.from.y); await t.mouse.move(pick.from.x, pick.from.y); return t.evaluate(() => (document.querySelector('#pdfContent') as HTMLElement).style.cursor); }, { timeout: 5000 }).toBe('grab');
    await t.mouse.down(); await t.mouse.move((pick.from.x + pick.to.x) / 2, (pick.from.y + pick.to.y) / 2, { steps: 4 }); await t.mouse.move(pick.to.x, pick.to.y, { steps: 4 }); await t.mouse.up();
    await expect.poll(async () => (await live()).tiles.find((x: Tile) => x.id === pick.id).box, { timeout: 10000, message: what }).toBe(pick.box);
    expect((await live()).tiles.filter((x: Tile) => x.id !== pick.id), what + ': the other words stay').toEqual(s.tiles.filter((x: Tile) => x.id !== pick.id));
  };
  const wide = async () => (await page.boundingBox())!.width;
  await t.waitForTimeout(1200); const usual = await wide(); expect(await dots(reader, page, COLORS.Purple)).toBeGreaterThan(20);
  await moveOne('usual size'); await shot(t, 'teacher-my-whiteboard-tiles-purple');
  await act('zoom-in').click(); await expect.poll(wide).toBeGreaterThan(usual * 1.05); await t.waitForTimeout(800);
  await shot(t, 'teacher-my-whiteboard-zoomed-in'); await moveOne('zoomed in');
  await act('zoom-out').click(); await expect.poll(async () => Math.abs(await wide() - usual)).toBeLessThan(3); await t.waitForTimeout(500); await shot(t, 'teacher-my-whiteboard-zoomed-back');
  const isFull = () => t.evaluate(() => { const s = document.getElementById('stage')!; return s.classList.contains('lesson-fullscreen') || document.fullscreenElement === s; });
  await t.locator('button:visible').filter({ hasText: /Full screen\s*$/ }).first().click(); await expect.poll(isFull).toBe(true); await t.waitForTimeout(1200);
  expect(await dots(reader, page, COLORS.Purple)).toBeGreaterThan(20); await moveOne('full screen'); await shot(t, 'teacher-my-whiteboard-full-screen');
  await act('fullscreen').click(); await expect.poll(isFull).toBe(false);
  for (const p of [A, B]) expect(await p.evaluate(() => { const b = document.querySelector('#myBoard') as HTMLElement | null; return !!b && b.getClientRects().length > 0; }), 'no boy gets a board before Send').toBe(false);

  // ---- Trop off, sent: the plain board, and checking, as always ----
  const arrived = async (trop: boolean) => {
    for (const p of [A, B]) {
      await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
      await expect.poll(async () => { const s = await state(p); return !!s?.act && s.act.style?.trop === true === trop && s.tiles.every(x => !x.box); }, { timeout: 45000 }).toBe(true);
      expect(JSON.stringify(await board(p)), 'no answers reach a boy').not.toMatch(/answers/i);
    }
  };
  const check = (p: Page) => p.locator('#myBoard').getByRole('button', { name: /Check answers/ }), note = (p: Page) => p.locator('#myBoard .boards-check-note');
  // Boy A gets two wrong and tries again; boy B has his own copy and gets all right.
  const solve = async (what: string) => {
    const made = await madeWith(t, facesOf((await state(A)).act)) as Made, all = made.activity.boxes.length, his = JSON.stringify((await state(B)).tiles);
    await put(A, twoWrong(made)); await check(A).click(); await expect(note(A)).toHaveText(`${all - 2} of ${all} right`, { timeout: 15000 });
    await shot(A, 'boy-A-' + what + '-two-wrong'); expect(JSON.stringify((await state(B)).tiles), 'boy B has his own copy').toBe(his);
    await A.locator('#myBoard').getByRole('button', { name: /Try again/ }).click(); await expect.poll(async () => (await state(A)).tiles.filter(x => x.box).length).toBe(all - 2);
    const left = await state(A), full = new Set(left.tiles.map(x => x.box).filter(Boolean)), used = new Set(left.tiles.filter(x => x.box).map(x => x.id));
    await put(A, made.activity.boxes.filter((b: any) => !full.has(b.id)).map((b: any) => { const id = made.answers[b.id].find(x => !used.has(x))!; used.add(id); return [id, b.id]; }));
    await check(A).click(); await expect(note(A)).toHaveText(new RegExp(`All ${all} right`), { timeout: 15000 });
    await put(B, right(await madeWith(t, facesOf((await state(B)).act)) as Made)); await check(B).click(); await expect(note(B)).toHaveText(new RegExp(`All ${all} right`), { timeout: 15000 });
    await shot(A, 'boy-A-' + what + '-all-right'); await shot(B, 'boy-B-' + what + '-all-right');
  };
  await open(1); await W.activity('meaning'); await setTrop(false); expect([...(await W.preview()).words].sort(), 'the plain words again (mixed anew after other pesukim)').toEqual([...off.words].sort());
  await W.to('students'); await W.next.click(); await expect(dialog).toBeHidden({ timeout: 60000 }); await arrived(false);
  const plainBoard = await state(A); expect(JSON.stringify(plainBoard)).not.toMatch(MARK); expect(JSON.stringify(plainBoard)).not.toContain('trop'); expect(aFonts, 'a plain board fetches no trop font').toEqual([]);
  await solve('plain');

  // ---- Trop in purple, three pesukim, sent: each boy his own copy ----
  await open(1, 2, 3); await W.activity('meaning'); await setTrop(true, 'Purple'); expect(await W.clean()).toEqual([]); await shot(t, 'teacher-preview-three-pesukim-purple');
  await W.to('students'); await W.next.click(); await expect(dialog).toBeHidden({ timeout: 60000 }); await arrived(true);
  const canvas = (p: Page) => p.locator('#myBoard .boards-focus canvas').first(), sung = await state(A);
  expect(sung.act.style).toMatchObject({ trop: true, tropColor: COLORS.Purple }); expect(sung.act.tiles.some((x: any) => MARK.test(x.trop || ''))).toBe(true);
  for (const x of sung.act.tiles) { expect(x.text, 'what is matched stays plain').not.toMatch(MARK); if (x.trop) expect(bare(x.trop)).toBe(bare(x.text)); }
  for (const p of [A, B]) await expect.poll(() => dots(reader, canvas(p), COLORS.Purple), { timeout: 20000 }).toBeGreaterThan(20);
  await shot(A, 'boy-A-purple-trop'); await shot(B, 'boy-B-purple-trop-small-laptop');
  await solve('purple-trop');
  await t.waitForTimeout(1500); await shot(t, 'teacher-grid-after-both-boys');
  await t.locator('.board-tile').filter({ has: t.locator('.board-name', { hasText: boys[0].name }) }).first().click(); await t.waitForTimeout(1200);
  expect(await dots(reader, t.locator('#boardsView .boards-focus canvas').first(), COLORS.Purple)).toBeGreaterThan(20); await shot(t, 'teacher-boy-A-large');
  await t.getByRole('button', { name: /Back to gallery/ }).click();

  // ---- Refresh, then saved in My files and opened again on an empty board ----
  const kept = await board(A), same = async () => JSON.stringify((await board(A))?.pages?.map((x: any) => [x.act, x.tiles])), want = JSON.stringify(kept.pages.map((x: any) => [x.act, x.tiles]));
  // (A board with only tiles and no drawing is not saved by itself, so he presses Save.)
  await A.reload({ waitUntil: 'domcontentloaded' }); await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 });
  await expect.poll(same, { timeout: 45000, message: 'the same after a refresh' }).toBe(want);
  await A.locator('#myBoard .boards-bar').getByRole('button', { name: /Save/ }).click();
  const status = A.locator('dialog.ftt-saved-dialog .ftt-saved-status'); await expect(status).toContainText('Saved as', { timeout: 60000 });
  const name = (/Saved as "([^"]+)"/.exec(await status.innerText()) || [])[1]; expect(name).toBeTruthy(); await expect(A.locator('dialog.ftt-saved-dialog')).toHaveCount(0, { timeout: 15000 });
  await t.getByRole('button', { name: /Blank boards/ }).click(); await expect.poll(async () => !!(await state(A))?.act, { timeout: 45000 }).toBe(false);
  await A.locator('#myBoard .boards-bar').getByRole('button', { name: /My files/ }).click();
  const row = A.locator('dialog.ftt-saved-dialog .ftt-saved-row').filter({ hasText: new RegExp(name.replace(/[()]/g, '\\$&') + '(\\d+ pages · )?Saved ') }); await expect(row).toHaveCount(1, { timeout: 45000 });
  await row.getByRole('button', { name: 'Open', exact: true }).click();
  await A.locator('dialog[aria-label="Please confirm"]').getByRole('button', { name: 'Open', exact: true }).click(); await expect(A.locator('dialog.ftt-saved-dialog')).toHaveCount(0, { timeout: 45000 });
  await expect.poll(same, { timeout: 45000, message: 'the same when opened from My files' }).toBe(want);
  await expect.poll(() => dots(reader, canvas(A), COLORS.Purple), { timeout: 20000 }).toBeGreaterThan(20); await shot(A, 'boy-A-saved-board-opened-again');

  // ---- All four ways of the two checkboxes, sent: both boys get it, the words stay whole, and checking is the same ----
  const letters = (s: string) => s.normalize('NFD').replace(/[\u0591-\u05bd\u05bf-\u05c2\u05c7]/g, '');
  for (const [nekudos, trop] of [[false, false], [false, true], [true, false], [true, true]]) {
    const what = `${nekudos ? 'nekudos' : 'no-nekudos'}-${trop ? 'trop' : 'no-trop'}`;
    await open(1); await W.showNekudos.setChecked(nekudos); await W.showTrop.setChecked(trop); await W.activity('meaning');
    if (trop) await expect.poll(above, { timeout: 30000 }).toMatch(MARK);
    const words = (await W.preview()).words; expect(MARK.test(words.join('')), what).toBe(trop); expect(NEKUDA.test(words.join('')), what).toBe(nekudos);
    expect(words.map(letters).sort(), what).toEqual(off.words.map(letters).sort()); expect(await W.clean(), what).toEqual([]); await shot(t, 'teacher-' + what);
    await W.to('students'); await W.next.click(); await expect(dialog).toBeHidden({ timeout: 60000 }); await arrived(trop);
    for (const p of [A, B]) {
      await expect.poll(async () => (await state(p)).act.style?.nekudos !== false, { timeout: 45000 }).toBe(nekudos);
      const act = (await state(p)).act; expect(act.tiles.map((x: any) => x.text).join(''), 'the words keep their nekudos').toMatch(NEKUDA);
    }
    await shot(A, 'boy-A-' + what); await shot(B, 'boy-B-' + what);
    await put(A, right(await madeWith(t, facesOf((await state(A)).act)) as Made)); await check(A).click(); await expect(note(A)).toHaveText(/All \d+ right/, { timeout: 15000 });
  }
  test.info().annotations.push({ type: 'pesukim', description: source }); console.log('Pesukim came from: ' + source);
});
