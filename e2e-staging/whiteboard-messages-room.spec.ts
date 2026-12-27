import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// A boy's own whiteboard: "Your last whiteboard was not saved. Bring it back?" and the drawing tip have their own room and never cover his board.
// They used to lie over the bottom left corner and over the first tiles.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="whiteboard-messages-room.spec.ts" -f students=5
const SITE = String(process.env.FTT_BOARDNOTE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_BOARDNOTE_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_BOARDNOTE_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_BOARDNOTE_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_BOARDNOTE_SHOTS || path.join('staging-results', 'board-note-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_BOARDNOTE_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
test.setTimeout(420000);
test.use({ actionTimeout: 30000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

const board = (p: Page) => p.evaluate(() => (window as any).ClassPointerBoards.exportBoard()) as Promise<any>;
const strokes = async (p: Page) => { const b = await board(p); return (b?.pages || [b]).flatMap((x: any) => x?.strokes || []) as any[]; };
const canvas = (p: Page) => p.locator('#myBoard .boards-focus canvas').first();
const question = (p: Page) => p.locator('#myBoard .boards-notice [role=alertdialog]');
const drafts = (p: Page) => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('ftt-board-draft:')).map(k => localStorage.getItem(k) || '').join('\n'));
async function draw(p: Page, from: [number, number], to: [number, number]) {
  // Known, not from this work: the first tool pressed on a board that just opened can jump back to Select. So: press until Pen stays.
  const pen = p.locator('#fttAnnotate .fa-tool[data-tool="pen"]');
  await expect(async () => { await pen.click(); await p.waitForTimeout(300); await expect(pen).toHaveAttribute('aria-pressed', 'true', { timeout: 500 }); }).toPass({ timeout: 15000 });
  const r = (await canvas(p).boundingBox())!;
  await p.mouse.move(r.x + from[0] * r.width, r.y + from[1] * r.height); await p.mouse.down();
  await p.mouse.move(r.x + to[0] * r.width, r.y + to[1] * r.height, { steps: 12 }); await p.mouse.up();
}
// Every piece of the question against the board, the top bar and the drawing tools; and each button can really be pressed.
const overlaps = (p: Page) => p.evaluate(() => {
  const bad: string[] = [], box = document.querySelector('#myBoard .boards-notice [role=alertdialog]')!;
  const parts = [box.firstElementChild!, ...box.querySelectorAll('button')], others: [string, Element][] = [
    ['the board', document.querySelector('#myBoard .boards-focus canvas')!], ['the top bar', document.querySelector('#myBoard .boards-bar')!], ['the drawing tools', document.querySelector('#fttAnnotate .fa-bar')!]];
  for (const part of parts) {
    const a = part.getBoundingClientRect();
    if (a.width < 1 || a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight) bad.push('off screen: ' + part.textContent);
    for (const [name, el] of others) { const b = el.getBoundingClientRect(); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(part.textContent + ' over ' + name); }
    const hit = document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2); if (!hit || !box.contains(hit)) bad.push('covered: ' + part.textContent);
  }
  const c = others[0][1].getBoundingClientRect(); if (c.bottom > innerHeight + 1 || c.right > innerWidth + 1 || c.width < 500) bad.push('board ' + [c.left, c.top, c.width, c.height].join());
  if (document.documentElement.scrollHeight > innerHeight + 1 && getComputedStyle(document.body).overflow !== 'hidden' && (document.querySelector('#myBoard') as HTMLElement).scrollHeight > innerHeight + 1) bad.push('the board page scrolls');
  return bad;
});

test('the unsaved whiteboard question and the drawing tip never cover a boy’s board, and both answers still work', async ({ browser }) => {
  const mk = async (w: number, h: number, boy: boolean) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx);
    if (boy) {
      // The boy's files cannot be saved here, so his board stays "not saved" and he is asked after a refresh.
      // (A plain "not allowed": with a dead connection the storage library would go on trying for 10 minutes.)
      await ctx.route(/firebasestorage\.googleapis\.com/, route => route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 403, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: route.request().method() === 'OPTIONS' ? '' : '{"error":{"code":403,"message":"Permission denied."}}' }));
      // Everything the two messages say, from the first moment.
      await ctx.addInitScript(() => {
        const w = window as any; w.floating = []; w.inBar = [];
        setInterval(() => {
          const tip = document.querySelector('#fttAnnotate .fa-tip') as HTMLElement | null, bar = document.querySelector('#myBoard .boards-tip');
          if (tip && !tip.hidden && tip.textContent && !w.floating.includes(tip.textContent)) w.floating.push(tip.textContent);
          if (bar?.textContent && !w.inBar.includes(bar.textContent)) w.inBar.push(bar.textContent);
        }, 40);
      });
    }
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p;
  };
  const t = await mk(1366, 768, false);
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

  // ---- The tip: in the top bar, with the right words, gone by itself, and nothing moves ----
  await Promise.all([A, B].map(async (p, i) => {
    await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
    await expect.poll(() => p.evaluate(() => (window as any).inBar), { timeout: 20000 }).toEqual(['Drawing on your whiteboard. Your teacher sees it.']);
    const during = await canvas(p).boundingBox();
    await shot(p, 'boy-' + 'AB'[i] + '-drawing-tip-in-the-top-bar');
    await expect(p.locator('#myBoard .boards-tip')).toHaveText('', { timeout: 10000 });
    expect(await canvas(p).boundingBox()).toEqual(during);
    expect(await p.evaluate(() => (window as any).floating), 'nothing floated over the board').toEqual([]);
  }));

  // ---- The question after a refresh ----
  const askAgain = async () => {
    await draw(A, [.2, .3], [.4, .5]);
    await expect.poll(async () => (await strokes(A)).length, { timeout: 15000 }).toBe(1);
    await expect.poll(() => drafts(A), { timeout: 40000 }).toContain('points');
    await A.evaluate(() => (window as any).ClassPointerBoards.newSlides());
    await expect.poll(async () => (await strokes(A)).length, { timeout: 15000 }).toBe(0);
    await A.waitForTimeout(2500);
    await A.reload({ waitUntil: 'domcontentloaded' });
    await expect(question(A)).toBeVisible({ timeout: 90000 });
  };
  await askAgain();
  await expect(question(A)).toContainText('was not saved before the page closed');
  for (const [w, h] of [[1280, 720], [1024, 768], [1366, 768]]) {
    await A.setViewportSize({ width: w, height: h }); await A.waitForTimeout(900);
    expect(await overlaps(A), w + 'x' + h).toEqual([]);
    await shot(A, 'boy-A-question-above-the-board-' + w + 'x' + h);
  }
  // He can go on drawing meanwhile, and the line is where he drew it.
  const small = (await canvas(A).boundingBox())!;
  await draw(A, [.6, .3], [.8, .6]);
  await expect.poll(async () => (await strokes(A)).length, { timeout: 15000 }).toBe(1);
  const points = (await strokes(A))[0].points, first = points[0], last = points[points.length - 1];
  for (const [got, want] of [[first.x, .6], [first.y, .3], [last.x, .8], [last.y, .6]]) expect(Math.abs(got - want)).toBeLessThan(.02);
  // Bring it back: the old line is back, and the board has its full size again.
  await question(A).getByRole('button', { name: 'Bring it back' }).click();
  await expect(question(A)).toHaveCount(0);
  await expect.poll(async () => (await strokes(A)).map((s: any) => Math.round(s.points[0].x * 10)), { timeout: 15000 }).toEqual([2]);
  await expect.poll(async () => (await canvas(A).boundingBox())!.height, { timeout: 5000 }).toBeGreaterThan(small.height + 10);
  await shot(A, 'boy-A-brought-back');

  // ---- Not now: the question goes, and his board stays as it is ----
  await A.evaluate(() => (window as any).ClassPointerBoards.newSlides());
  await expect.poll(async () => (await strokes(A)).length, { timeout: 15000 }).toBe(0);
  await askAgain();
  for (let i = 0; i < 6 && await question(A).count(); i += 1) { await question(A).getByRole('button', { name: 'Not now' }).click(); await A.waitForTimeout(1200); }
  await expect(question(A)).toHaveCount(0);
  expect(await strokes(A)).toEqual([]);
  await expect(A.locator('#myBoard .boards-notice')).toBeHidden();
  await shot(A, 'boy-A-after-not-now');
  expect(await A.evaluate(() => (window as any).floating)).toEqual([]);
});
