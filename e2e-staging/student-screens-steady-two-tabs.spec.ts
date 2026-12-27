import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Student Screens on a staging preview, two fictional boys, ONE teacher with TWO tabs:
//  - tab A runs the lesson, tab B (a second Class Pointer tab) shows Student Screens and must not kick A out or drop the boys;
//  - a boy changes page / his connection drops: his tile stays (last picture, "Reconnecting…"), then comes back;
//  - the boy's pointer lines up with where he really is; his open dropdown shows in the teacher's large view.
//   FTT_STEADY_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>   (teacher account only)
const SITE = String(process.env.FTT_STEADY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_STEADY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_STEADY_SHOTS || path.join('staging-results', 'steady-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
test.skip(!SITE || !teacher?.uid || (!!process.env.CI && !process.env.ACCESS_TOKEN), 'NOT VERIFIED: needs FTT_STEADY_PREVIEW and the staging credentials file.');
test.setTimeout(600000);
test.use({ actionTimeout: 60000 });

let CLASS = '';
let boys: { id: string; name: string; passcode: string }[] = [];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const node = (...args: string[]) => execFileSync('node', args, { encoding: 'utf8' }).trim();
test.beforeAll(() => {
  node('scripts/staging-test-boys.mjs', 'create', '2', '--prefix', 'steady');
  boys = JSON.parse(fs.readFileSync(path.join('staging-results', 'steady-boys.local.json'), 'utf8')).boys;
  CLASS = node('scripts/staging-test-class.mjs', 'create', '--name', 'steady-tiles', '--teacher', teacher.uid, ...boys.flatMap(b => ['--student', b.id])).split(/\s+/).pop()!;
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { node('scripts/staging-test-class.mjs', 'delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
  try { node('scripts/staging-test-boys.mjs', 'delete', '--prefix', 'steady'); } catch { console.error('Could not delete the temporary boys'); }
});

test('two teacher tabs, steady tiles, aligned pointer, visible dropdown', async ({ browser }) => {
  const mk = async (w: number, h: number) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const classroom = `${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`;

  // ---- Teacher tab A: runs the lesson ----
  const a = await mk(1366, 768);
  await a.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await a.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await a.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await a.goto(classroom, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => a.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

  // ---- Two boys sign in ----
  const pages: Page[] = [];
  for (const boy of boys) {
    const s = await mk(1280, 720); pages.push(s);
    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await s.locator('#studentNameInput').fill(boy.name);
    await s.locator('#classPinInput').fill(boy.passcode);
    await s.locator('#studentSignInBtn').click();
    const pick = s.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
    await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 60000 });
    if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  }
  const presenceOf = (p: Page) => p.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0);
  await expect.poll(() => presenceOf(a), { timeout: 180000 }).toBeGreaterThanOrEqual(2);
  await shot(a, 'tab-A-lesson-with-2-boys-connected');

  // ---- Teacher tab B: a second Class Pointer tab for the same class ----
  const b = await a.context().newPage();
  await b.goto(classroom, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => b.evaluate(() => (window as any).ClassPointerTeacherTabs?.isCompanion?.()), { timeout: 60000 }).toBe(true);
  await b.waitForTimeout(4000);
  // Tab A was NOT taken over and the boys are still connected to it.
  expect(await a.evaluate(() => (window as any).ClassPointerBridge?.started?.()), 'tab A still runs the lesson').toBe(true);
  expect(await presenceOf(a), 'boys still connected to tab A').toBeGreaterThanOrEqual(2);
  expect(await a.locator('.cp-taken, [class*="taken"]:visible').count(), 'no "taken over" notice in tab A').toBe(0);
  await shot(a, 'tab-A-still-teaching-after-tab-B-opened');
  await shot(b, 'tab-B-second-tab-companion');
  // Student Screens in tab B.
  await expect.poll(() => presenceOf(b), { timeout: 30000 }).toBeGreaterThanOrEqual(2);
  await b.getByRole('button', { name: /^Student Screens/ }).click();
  await expect.poll(() => b.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);
  await expect.poll(() => b.evaluate(() => document.querySelectorAll('.board-tile .board-mirror .replayer-wrapper').length), { timeout: 120000 }).toBe(2);
  await b.waitForTimeout(3000);
  await shot(b, 'tab-B-student-screens-2-boys-live');

  // ---- Tiles stay steady: boy 1 changes page, boy 2's connection drops ----
  const tileCount = () => b.locator('.board-tile').count();
  const minTiles = { v: 99 };
  const sampler = (async () => { for (let i = 0; i < 160; i++) { minTiles.v = Math.min(minTiles.v, await tileCount()); await b.waitForTimeout(250); } })();
  await pages[0].goto(SITE + '/chazara/index.html', { waitUntil: 'domcontentloaded' });
  await pages[1].evaluate(() => (window as any).ClassPointerConn?.simulateDrop?.());
  await b.waitForTimeout(1500);
  const heldNow = await b.locator('.board-tile.held').count();
  await shot(b, 'tab-B-tiles-while-boy-changes-page-and-other-reconnects');
  console.log('held tiles during blip:', heldNow);
  await expect.poll(() => presenceOf(b), { timeout: 120000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(() => b.locator('.board-tile.held').count(), { timeout: 120000 }).toBe(0);
  await sampler;
  expect(minTiles.v, 'a tile never disappeared').toBe(2);
  await expect.poll(() => b.evaluate(() => document.querySelectorAll('.board-tile .board-mirror .replayer-wrapper').length), { timeout: 120000 }).toBe(2);
  await shot(b, 'tab-B-tiles-back-after-reconnect');
  expect(await a.evaluate(() => (window as any).ClassPointerBridge?.started?.())).toBe(true);

  // ---- Boy 1 is back on a plain page for the pointer and dropdown checks ----
  await pages[0].goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => pages[0].evaluate(() => !!document.querySelector('#studentBar') && !(document.querySelector('#studentBar') as HTMLElement).classList.contains('hidden')), { timeout: 60000 }).toBe(true);
  await expect.poll(() => presenceOf(b), { timeout: 120000 }).toBeGreaterThanOrEqual(2);
  // Which boy fills the first tile is not fixed, so both boys get the same test dropdown and both pointers move together.
  for (const p of pages) await p.evaluate(() => {
    const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:60px;top:200px;background:#fff;padding:8px;border:1px solid #888;z-index:5';
    box.innerHTML = '<label>Pick: <select id="steadyPick"><option>Alef</option><option>Beis</option><option>Gimmel</option><option>Daled</option></select></label>';
    document.body.appendChild(box);
  });
  await b.locator('.board-tile').first().click();
  await expect.poll(() => b.evaluate(() => !!document.querySelector('.board-mirror-large .replayer-wrapper')), { timeout: 60000 }).toBe(true);
  await b.waitForTimeout(2500);

  // Pointer: park the boy's mouse at known places; the teacher's dot must be at the same fraction of the replayed window.
  const check = async (x: number, y: number) => {
    for (const p of pages) { await p.mouse.move(x, y, { steps: 5 }); await p.mouse.move(x + 1, y + 1); }
    await b.waitForTimeout(1500);
    return b.evaluate(({ x, y }) => {
      const host = document.querySelector('.board-mirror-large') as HTMLElement;
      const dot = host.querySelector('.lm-ptr') as HTMLElement | null;
      const wrap = host.querySelector('.replayer-wrapper') as HTMLElement;
      if (!dot || dot.style.display === 'none') return { ok: false, reason: 'no dot' };
      const r = wrap.getBoundingClientRect(), d = dot.getBoundingClientRect();
      const expectX = r.left + ((x + 1) / 1280) * r.width, expectY = r.top + ((y + 1) / 720) * r.height;
      return { ok: true, dx: Math.round((d.left + d.width / 2 - expectX) * 10) / 10, dy: Math.round((d.top + d.height / 2 - expectY) * 10) / 10, scale: Math.round((r.width / 1280) * 100) / 100 };
    }, { x, y });
  };
  const spots = [[200, 150], [640, 360], [1100, 600]];
  for (const [x, y] of spots) {
    const r: any = await check(x, y);
    console.log('pointer check', x, y, JSON.stringify(r));
    expect(r.ok, 'the boy\'s pointer is drawn').toBe(true);
    expect(Math.abs(r.dx), `x lines up at ${x},${y}`).toBeLessThanOrEqual(3);
    expect(Math.abs(r.dy), `y lines up at ${x},${y}`).toBeLessThanOrEqual(3);
  }
  await shot(b, 'tab-B-large-view-pointer-lines-up');

  // Dropdown: the boy opens it, the teacher sees the list with his choice highlighted, then it closes when he picks.
  for (const p of pages) { await p.locator('#steadyPick').focus(); await p.locator('#steadyPick').click(); }
  await expect.poll(() => b.evaluate(() => { const m = document.querySelector('.board-mirror-large .lm-menu') as HTMLElement | null; return !!m && m.style.display === 'block' ? m.innerText : ''; }), { timeout: 20000 }).toContain('Gimmel');
  const menuText = await b.evaluate(() => (document.querySelector('.board-mirror-large .lm-menu') as HTMLElement).innerText);
  expect(menuText).toContain('Alef'); expect(menuText).toContain('Daled');
  await shot(b, 'tab-B-large-view-boys-open-dropdown-shown');
  for (const p of pages) await p.locator('#steadyPick').selectOption('Beis');
  await expect.poll(() => b.evaluate(() => (document.querySelector('.board-mirror-large .lm-menu') as HTMLElement).style.display), { timeout: 20000 }).toBe('none');
  await shot(b, 'tab-B-dropdown-closed-after-pick');

  // ---- Closing tab B changes nothing for the lesson or the boys ----
  await b.close();
  await a.waitForTimeout(4000);
  expect(await a.evaluate(() => (window as any).ClassPointerBridge?.started?.()), 'tab A keeps teaching after tab B closes').toBe(true);
  expect(await presenceOf(a), 'boys still connected after tab B closes').toBeGreaterThanOrEqual(2);
  await shot(a, 'tab-A-unchanged-after-tab-B-closed');
});
