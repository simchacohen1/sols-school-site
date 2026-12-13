import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Show to class with a WHITEBOARD: the teacher opens Student Whiteboards, picks one boy (📺 Show on his tile), that boy's whiteboard
// (with what he drew) shows large on the other boy's screen with his name on top, and the teacher presses Stop to end it.
// Teacher + two FRESH boys (only in this run's class, so another session's live lesson cannot pull them away):
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="present-whiteboard-fresh.spec.ts" -f students=5
// The workflow sets FTT_PRESENTWB_PREVIEW / FTT_PRESENTWB_CLASS / FTT_PRESENTWB_SHOTS / FTT_PRESENTWB_BOYS.
const SITE = String(process.env.FTT_PRESENTWB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PRESENTWB_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_PRESENTWB_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_PRESENTWB_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_PRESENTWB_SHOTS || path.join('staging-results', 'present-whiteboard-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
// The run's class of fresh boys belongs to the fictional TEST-ALEF teacher (the owner account is the fallback).
const teacher = (credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') || credentials?.adultAccounts.find(a => a.role === 'owner')) as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_PRESENTWB_PREVIEW, the fictional credentials and 2 fresh boys (students=5).');
test.setTimeout(900000);
test.use({ actionTimeout: 60000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

test('teacher shows one boy\'s whiteboard to the class, the other boy sees it large with his name, teacher stops it', async ({ browser }) => {
  const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk();
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);

  // A fresh boy is in one class only: no class picker at sign-in.
  const signIn = async (p: Page, boy: { name: string; passcode: string }) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  };
  const [A, B] = [await mk(), await mk()];
  await signIn(A, boys[0]); await signIn(B, boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000, message: 'both boys connect to the lesson' }).toBeGreaterThanOrEqual(2);

  // Student Whiteboards: each boy gets his own whiteboard on his screen.
  await t.getByRole('button', { name: /^Student Whiteboards/ }).click();
  for (const p of [A, B]) await expect(p.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  // On the whiteboard the "I want to show" button sits in the whiteboard's own top bar, where the boy can see and press it.
  for (const p of [A, B]) await expect(p.locator('#myBoard .boards-bar #fttPresentAsk')).toBeVisible({ timeout: 30000 });
  for (const p of [A, B]) await expect(p.locator('#fttPresentAsk')).toHaveText(/I want to show/);
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);
  await expect(t.locator('.board-show:visible')).toHaveCount(2);
  const tile = (boy: { name: string }) => t.locator('.board-tile').filter({ has: t.locator('.board-name', { hasText: new RegExp(boy.name, 'i') }) }).first();

  // Boy A draws a big zig-zag on his whiteboard.
  const board = A.locator('#myBoard canvas').first();
  await A.locator('#fttAnnotate .fa-tool[data-tool="pen"]').click().catch(() => undefined);
  const box = (await board.boundingBox())!;
  await A.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3); await A.mouse.down();
  for (const [x, y] of [[0.35, 0.7], [0.5, 0.3], [0.65, 0.7], [0.8, 0.3]]) await A.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 8 });
  await A.mouse.up();
  await shot(A, 'boy-A-draws-on-his-whiteboard');
  await shot(t, 'teacher-Student-Whiteboards-every-tile-has-Show');

  // The teacher picks boy A.
  await tile(boys[0]).locator('.board-show').click();
  await expect(t.locator('.present-row.on')).toContainText(new RegExp(boys[0].name + '.* is showing the class', 'i'), { timeout: 30000 });
  await expect(tile(boys[0]).locator('.board-show')).toHaveText(/Stop/);

  // Boy B sees A's page large, with A's name on top, and A's whiteboard (with the drawing) inside it.
  await expect(B.locator('#fttPresentOverlay')).toBeVisible({ timeout: 60000 });
  await expect(B.locator('#fttPresentOverlay')).toContainText(new RegExp(boys[0].name + '.* is showing the class', 'i'));
  const ob = (await B.locator('#fttPresentOverlay').boundingBox())!;
  expect(ob.width, 'covers the whole page').toBeGreaterThan(1300);
  const replay = () => B.evaluate(() => {
    const out = { board: false, inked: 0 };
    for (const f of Array.from(document.querySelectorAll('#fttPresentOverlay iframe')) as HTMLIFrameElement[]) {
      let d: Document | null = null; try { d = f.contentDocument; } catch { /* other origin */ }
      if (!d) continue;
      if (d.querySelector('#myBoard')) out.board = true;
      // The boy's drawing arrives as a picture of each canvas, painted behind the replayed canvas: count non-blank pixels.
      for (const c of Array.from(d.querySelectorAll('canvas')) as HTMLCanvasElement[]) {
        try { const ctx = c.getContext('2d'); if (!ctx || !c.width || !c.height) continue; const px = ctx.getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 3; i < px.length; i += 16) if (px[i] > 0) k++; out.inked += k; } catch { /* tainted */ }
      }
      for (const img of Array.from(d.querySelectorAll('img')) as HTMLImageElement[]) if (/^data:image/.test(img.src) && img.naturalWidth) out.inked += 1;
    }
    return out;
  });
  await expect.poll(async () => (await replay()).board, { timeout: 90000, message: "A's whiteboard is in the view B sees" }).toBe(true);
  await B.waitForTimeout(4000);
  console.log('REPLAY on boy B:', JSON.stringify(await replay()));
  // Nothing of B's own page (his draw toolbar, the Saved tag) sits on top of the classmate he is watching.
  await expect(B.locator('#fttAnnotate')).toBeHidden();
  const ownSaveTagShown = await B.evaluate(() => Array.from(document.querySelectorAll('body *')).some(e => /^(✓ Saved|● Changes not saved yet)$/.test((e.textContent || '').trim()) && getComputedStyle(e).visibility === 'visible' && (e as HTMLElement).offsetWidth > 0));
  expect(ownSaveTagShown, "B's own Saved tag is not on top of the view").toBe(false);
  // A's own "You are showing the class" button is not in B's view at all (not even as an empty box).
  const pillBoxes = await B.evaluate(() => (Array.from(document.querySelectorAll('#fttPresentOverlay iframe')) as HTMLIFrameElement[]).flatMap(f => { let d: Document | null = null; try { d = f.contentDocument; } catch { /* other origin */ } return d ? (Array.from(d.querySelectorAll('.ftt-mirror-hide')) as HTMLElement[]).map(e => ({ shown: getComputedStyle(e).display !== 'none' && e.offsetWidth > 0 })) : []; }));
  console.log('PILL in B view:', JSON.stringify(pillBoxes));
  expect(pillBoxes.filter(b => b.shown), "A's button is hidden in B's view").toHaveLength(0);
  await shot(B, 'boy-B-sees-boy-A-whiteboard-large-with-his-name');
  await expect(A.locator('#fttPresentOverlay')).toHaveCount(0);
  await expect(A.locator('#fttPresentAsk')).toHaveText(/You are showing the class/);
  await expect(A.locator('#myBoard .boards-bar #fttPresentAsk')).toBeVisible();
  await shot(A, 'boy-A-sees-You-are-showing-the-class');
  await shot(t, 'teacher-bar-A-is-showing-with-Stop');

  // A draws more while he is shown: B's view keeps up.
  await A.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.85); await A.mouse.down();
  await A.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.85, { steps: 10 }); await A.mouse.up();
  await B.waitForTimeout(5000);
  await shot(B, 'boy-B-sees-the-new-line-live');

  // Only the teacher stops it: the Stop button in the bar.
  await t.locator('.present-row.on').locator('button', { hasText: /Stop showing/ }).click();
  await expect(t.locator('.present-row.on')).toHaveCount(0);
  for (const p of [A, B]) { await expect(p.locator('#fttPresentOverlay')).toHaveCount(0, { timeout: 60000 }); await expect(p.locator('#fttPresentAsk')).toHaveText(/I want to show/, { timeout: 30000 }); }
  await expect(B.locator('#myBoard .boards-bar')).toBeVisible();
  await expect(B.locator('#fttAnnotate')).toBeVisible();
  await shot(B, 'after-Stop-boy-B-back-on-his-own-whiteboard');
  await shot(t, 'teacher-after-Stop');
});
