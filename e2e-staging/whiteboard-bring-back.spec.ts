import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// "Bring it back?" and a new activity from the teacher. The old whiteboard may never land on the teacher's activity, and the boy's old copy is
// never lost: the question waits, and comes back when his board is blank again. Both orders: the question first, and the activity first.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="whiteboard-bring-back.spec.ts" -f students=5
const SITE = String(process.env.FTT_BRINGBACK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_BRINGBACK_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_BRINGBACK_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_BRINGBACK_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_BRINGBACK_SHOTS || path.join('staging-results', 'bring-back-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_BRINGBACK_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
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


const board = (p: Page) => p.evaluate(() => (window as any).ClassPointerBoards.exportBoard()) as Promise<any>;
const canvas = (p: Page) => p.locator('#myBoard .boards-focus canvas').first();
const question = (p: Page) => p.locator('#myBoard .boards-notice [role=alertdialog]');
// Where each of the boy's own lines starts (in tenths of the board): how the test tells the lines apart.
const lines = async (p: Page) => { const b = await board(p); return (b?.pages || [b]).flatMap((x: any) => x?.strokes || []).filter((s: any) => s.by !== 'teacher' && s.tool !== 'text').map((s: any) => Math.round(s.points[0].x * 10)) as number[]; };
const acts = async (p: Page) => { const b = await board(p); return (b?.pages ? b.pages.map((x: any) => x.act) : [b?.activity]).map((a: any) => a?.tiles ? a.tiles.length + ' tiles, ' + a.boxes.map((x: any) => x.label).join('/') : 'none') as string[]; };
const placed = async (p: Page) => { const b = await board(p); return ((b?.pages?.[0]?.tiles || b?.tiles || []) as any[]).map(x => x.id + ':' + x.box + ':' + x.x.toFixed(2)).join(); };
const kept = (p: Page) => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('ftt-board-draft:')).map(k => localStorage.getItem(k) || '').join('\n'));
async function draw(p: Page, from: [number, number], to: [number, number]) {
  // Known, not from this work: the first tool pressed on a board that just opened can jump back to Select. So: press until Pen stays.
  const pen = p.locator('#fttAnnotate .fa-tool[data-tool="pen"]');
  await expect(async () => { await pen.click(); await p.waitForTimeout(300); await expect(pen).toHaveAttribute('aria-pressed', 'true', { timeout: 500 }); }).toPass({ timeout: 15000 });
  const r = (await canvas(p).boundingBox())!;
  await p.mouse.move(r.x + from[0] * r.width, r.y + from[1] * r.height); await p.mouse.down();
  await p.mouse.move(r.x + to[0] * r.width, r.y + to[1] * r.height, { steps: 12 }); await p.mouse.up();
}

test('a new activity is never replaced by the old whiteboard, in either order, and the old copy can still be brought back', async ({ browser }) => {
  const files = { refused: false };
  const mk = async (w: number, h: number, boy: boolean) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx);
    if (boy) await ctx.route(/firebasestorage\.googleapis\.com/, async route => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (files.refused) return route.fulfill({ status: 403, contentType: 'application/json', headers: cors, body: '{"error":{"code":403,"message":"Permission denied."}}' });
      // A preview address is not in the staging bucket's CORS list: only the headers are added.
      try { const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), ...cors, 'access-control-expose-headers': '*' } }); } catch (_) { await route.abort().catch(() => undefined); }
    });
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p;
  };
  const t = await mk(1366, 768, false);
  await t.route(/www\.sefaria\.org\/api\/texts\//, async route => {
    try { const r = await route.fetch({ timeout: 15000 }); const body = await r.json(); if (Array.isArray(body.he) && body.he.length) { await route.fulfill({ response: r, json: body }); return; } } catch (_) { /* refused */ }
    await route.fulfill({ json: FALLBACK, headers: { 'access-control-allow-origin': '*' } });
  });
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);
  const A = await mk(1366, 768, true), B = await mk(1280, 720, true);
  await Promise.all([A, B].map(async (p, i) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await p.locator('#studentNameInput').fill(boys[i].name); await p.locator('#classPinInput').fill(boys[i].passcode); await p.locator('#studentSignInBtn').click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  }));
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(2);
  await t.getByRole('button', { name: /^Student Whiteboards/ }).click();

  for (const p of [A, B]) await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });

  const dialog = t.getByRole('dialog', { name: 'Hebrew word tiles' }), picker = dialog.locator('.boards-tiles-pick');
  const nums = picker.getByRole('group', { name: 'Posuk', exact: true }), meanings = picker.locator('.boards-tiles-card').nth(0);
  const pick = async (posuk: number) => {
    if (!await dialog.isVisible()) await t.getByRole('button', { name: /Hebrew tiles/ }).click();
    await expect(nums.or(picker.getByLabel('Perek 1', { exact: true })).or(picker.getByRole('button', { name: 'בראשית' })).first()).toBeVisible({ timeout: 30000 });
    if (await picker.getByRole('button', { name: 'בראשית' }).isVisible().catch(() => false) && !await nums.isVisible().catch(() => false)) {
      await picker.getByRole('button', { name: 'בראשית' }).click({ timeout: 30000 });
      await picker.getByLabel('Perek 1', { exact: true }).click();
    }
    await nums.getByLabel('Posuk ' + posuk, { exact: true }).click({ timeout: 30000 });
    await expect(meanings.getByRole('button', { name: /Match the meanings/ })).toBeEnabled({ timeout: 30000 });
  };
  const tilesOn = (p: Page, n: number) => expect.poll(async () => (await acts(p)).filter(x => x !== 'none').length, { timeout: 45000 }).toBe(n);
  const sendOne = async (posuk: number) => { await pick(posuk); await meanings.getByRole('button', { name: /Match the meanings/ }).click(); await expect(dialog).toBeHidden({ timeout: 30000 }); for (const p of [A, B]) await tilesOn(p, 1); };
  const sendList = async () => {
    await pick(1); await meanings.getByRole('button', { name: /Add to list/ }).click();
    await pick(5); await meanings.getByRole('button', { name: /Match the meanings/ }).click();
    await picker.getByRole('button', { name: /Send to every student/ }).click(); await expect(dialog).toBeHidden({ timeout: 30000 });
    for (const p of [A, B]) await tilesOn(p, 2);
  };
  const blank = async () => { await t.getByRole('button', { name: /Blank boards/ }).click(); for (const p of [A, B]) await tilesOn(p, 0); };
  const mark = (i: number) => t.locator('.board-tile').filter({ has: t.locator('.board-name', { hasText: boys[i].name }) }).first();
  const reload = async () => { await A.reload({ waitUntil: 'domcontentloaded' }); await expect(A.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 90000 }); };
  // A line that could not be saved, a blank board, and a refresh: he is asked.
  const unsaved = async (x: number) => {
    await draw(A, [x / 10, .3], [x / 10 + .2, .5]);
    await expect.poll(() => lines(A), { timeout: 15000 }).toEqual([x]);
    const before = await kept(A);
    await expect.poll(async () => { const now = await kept(A); return now !== before && now.includes('points'); }, { timeout: 40000 }).toBe(true);
    await A.evaluate(() => (window as any).ClassPointerBoards.newSlides());
    await expect.poll(() => lines(A), { timeout: 15000 }).toEqual([]);
    await A.waitForTimeout(2500); await reload();
    await expect(question(A)).toBeVisible({ timeout: 90000 });
  };
  // The question must be gone by itself, and the teacher's activity whole. On a page where it is still up, the button is pressed to see what it does.
  const collide = async (what: string, wait: number) => {
    const want = await acts(B), other = await placed(B), mine = await placed(A);
    await A.waitForTimeout(wait);
    const asked = await question(A).isVisible();
    await shot(A, 'boy-A-' + what);
    expect.soft(asked, what + ': no question over a new activity').toBe(false);
    if (asked) { await question(A).getByRole('button', { name: 'Bring it back' }).click(); await A.waitForTimeout(2000); await shot(A, 'boy-A-' + what + '-after-pressing-bring-it-back'); }
    console.log(what + ': asked=' + asked + ' board=' + JSON.stringify(await acts(A)) + ' old lines=' + JSON.stringify(await lines(A)));
    expect.soft(await acts(A), what + ': the activity is whole').toEqual(want);
    expect.soft(await lines(A), what + ': no old lines on it').toEqual([]);
    expect.soft(await placed(A), what + ': his words did not move').toBe(mine);
    expect.soft(await kept(A), what + ': the old copy is still on his computer').toContain('points');
    expect(await placed(B), 'the other boy').toBe(other); expect(await lines(B)).toEqual([]); await expect(question(B)).toHaveCount(0);
    await shot(t, 'teacher-' + what);
  };

  // ---- A board he saved in My files, from before ----
  await draw(A, [.1, .7], [.3, .8]);
  await expect.poll(() => lines(A), { timeout: 15000 }).toEqual([1]);
  // The automatic save first: his Save button makes a file of its own, and when both start together the two files get the same name.
  await expect(A.locator('.ftt-autosave')).toHaveText('✓ Saved', { timeout: 60000 });
  await A.locator('#myBoard .boards-bar').getByRole('button', { name: /Save/ }).click();
  const status = A.locator('dialog.ftt-saved-dialog .ftt-saved-status');
  await expect(status).toContainText('Saved as', { timeout: 60000 });
  const name = (/Saved as "([^"]+)"/.exec(await status.innerText()) || [])[1];
  await expect(A.locator('dialog.ftt-saved-dialog')).toHaveCount(0, { timeout: 15000 });
  await A.evaluate(() => (window as any).ClassPointerBoards.newSlides());
  await expect.poll(() => lines(A), { timeout: 15000 }).toEqual([]);

  // ---- Order 1: the question is up, then the activity comes ----
  files.refused = true;
  await unsaved(2);
  await shot(A, 'boy-A-the-question');
  await sendOne(1);
  await collide('question-first', 4500);
  // ---- Order 2: the activity is up, then the page is refreshed ----
  await reload(); await tilesOn(A, 1);
  await collide('activity-first-after-a-refresh', 20000);

  // ---- The old copy: blank boards, he is asked again; a list of boards comes meanwhile; blank again; and it comes back ----
  await blank();
  await expect(question(A)).toBeVisible({ timeout: 45000 });
  await sendList();
  await collide('question-first-list-of-boards', 4500);
  await reload(); await tilesOn(A, 2);
  await collide('list-first-after-a-refresh', 20000);
  await blank();
  await expect(question(A)).toBeVisible({ timeout: 45000 });
  await question(A).getByRole('button', { name: 'Bring it back' }).click();
  await expect.poll(() => lines(A), { timeout: 15000 }).toEqual([2]);
  await expect(question(A)).toHaveCount(0);
  await shot(A, 'boy-A-the-old-board-is-back');
  await expect.poll(() => mark(0).locator('canvas').first().isVisible(), { timeout: 15000 }).toBe(true);
  await shot(t, 'teacher-the-old-board-is-back');
  expect(await lines(B)).toEqual([]);

  // ---- Not now, after waiting behind an activity: the copy he turned down is gone, and stays gone ----
  await A.evaluate(() => (window as any).ClassPointerBoards.newSlides());
  await expect.poll(() => lines(A), { timeout: 15000 }).toEqual([]);
  await unsaved(5);
  await sendOne(5);
  await collide('second-time-question-first', 4500);
  await blank();
  await expect(question(A)).toBeVisible({ timeout: 45000 });
  for (let i = 0; i < 6 && await question(A).count(); i += 1) { await question(A).getByRole('button', { name: 'Not now' }).click(); await A.waitForTimeout(1500); }
  await expect(question(A)).toHaveCount(0);
  expect(await lines(A)).toEqual([]); expect(await kept(A)).not.toContain('points');
  await reload(); await A.waitForTimeout(12000);
  await expect(question(A)).toHaveCount(0);

  // ---- The board from My files still opens ----
  files.refused = false;
  await A.locator('#myBoard .boards-bar').getByRole('button', { name: /My files/ }).click();
  // The name with its "Saved" date right after it, so "(2)" is not mistaken for the first one.
  const row = A.locator('dialog.ftt-saved-dialog .ftt-saved-row').filter({ hasText: name + 'Saved ' });
  await expect(row).toHaveCount(1, { timeout: 45000 });
  await row.getByRole('button', { name: 'Open', exact: true }).click();
  await A.locator('dialog[aria-label="Please confirm"]').getByRole('button', { name: 'Open', exact: true }).click();
  await expect(A.locator('dialog.ftt-saved-dialog')).toHaveCount(0, { timeout: 45000 });
  await expect.poll(() => lines(A), { timeout: 15000 }).toEqual([1]);
  await shot(A, 'boy-A-old-saved-board-opened');
  expect(await lines(B)).toEqual([]);
});
