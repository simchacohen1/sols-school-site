import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Live, 23 Dec 2026, B3 ET: the lesson ended while a second teacher tab showed Student Screens. That tab went on showing the boys of the lesson
// that was gone ("11 of 13 connected", every tile "Reconnecting… 2-23 min ago") until the teacher refreshed it.
// Two ways a lesson goes without this tab being told: (1) it ended while this tab was in the background; (2) the lesson tab crashed.
// Each time the old tiles must go, the tab must say why, and the next lesson must appear by itself.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="student-screens-lesson-gone.spec.ts" -f students=2
const SITE = String(process.env.FTT_GONE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_GONE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_GONE_SHOTS || path.join('staging-results', 'gone-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
// (The run on GitHub hands over its staging token only to a spec that names process.env.ACCESS_TOKEN; here it is for the two test-data helpers.)
test.skip(!SITE || !teacher?.uid || (!!process.env.CI && !process.env.ACCESS_TOKEN), 'NOT VERIFIED: needs FTT_GONE_PREVIEW and the staging credentials.');
test.setTimeout(480000);
test.use({ actionTimeout: 60000 });

let CLASS = '';
let boys: { id: string; name: string; passcode: string }[] = [];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const node = (...args: string[]) => execFileSync('node', args, { encoding: 'utf8' }).trim();
test.beforeAll(() => {
  node('scripts/staging-test-boys.mjs', 'create', '2', '--prefix', 'gone');
  boys = JSON.parse(fs.readFileSync(path.join('staging-results', 'gone-boys.local.json'), 'utf8')).boys;
  CLASS = node('scripts/staging-test-class.mjs', 'create', '--name', 'gone-tiles', '--teacher', teacher.uid, ...boys.flatMap(b => ['--student', b.id])).split(/\s+/).pop()!;
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { node('scripts/staging-test-class.mjs', 'delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
  try { node('scripts/staging-test-boys.mjs', 'delete', '--prefix', 'gone'); } catch { console.error('Could not delete the temporary boys'); }
});

test('Student Screens never keeps the tiles of a lesson that is gone', async ({ browser }) => {
  const mk = async (w: number, h: number) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const classroom = `${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`;
  let a = await mk(1366, 768);
  await a.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await a.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await a.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  const teach = async (p: Page) => {
    await p.goto(classroom, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => p.evaluate(() => (window as any).ClassPointerTeacherTabs?.state?.().owner).catch(() => false), { timeout: 60000, message: 'this tab runs the lesson' }).toBe(true);
  };
  await teach(a);
  for (const boy of boys) {
    const s = await mk(1280, 720);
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

  // The second tab. A headless browser never slows a hidden tab, so the test does it: hidden, and repeating timers once in 64 seconds.
  const b = await a.context().newPage();
  await b.addInitScript(() => {
    const w = window as any, real = window.setInterval.bind(window);
    w.setInterval = (fn: any, ms: number, ...args: any[]) => real(() => { if (!w.__background) fn(...args); }, ms);
    w.__setBackground = (on: boolean) => { w.__background = on; document.dispatchEvent(new Event('visibilitychange')); };
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => !!w.__background });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (w.__background ? 'hidden' : 'visible') });
  });
  await b.goto(classroom, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => b.evaluate(() => (window as any).ClassPointerTeacherTabs?.isCompanion?.()), { timeout: 60000 }).toBe(true);
  await expect.poll(() => b.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 120000, message: 'both boys are in the second tab' }).toBe(2);
  await b.waitForTimeout(3000);
  await expect(async () => { await b.getByRole('button', { name: /^Student Screens/ }).click(); await expect(b.locator('.board-tile')).toHaveCount(2, { timeout: 8000 }); }).toPass({ timeout: 60000 });
  await b.evaluate(() => { (window as any).__same = true; });
  const tags = () => b.locator('.board-tile').evaluateAll(list => list.map(t => (t as HTMLElement).innerText.replace(/\s+/g, ' ')));
  const allLive = async (why: string) => {
    await expect.poll(async () => { const t = await tags(); return t.length === 2 && !t.some(x => /Reconnecting|Left sols|Old picture|Opening/.test(x)); }, { timeout: 90000, message: why + ': both tiles are live' }).toBe(true);
    await expect.poll(() => b.locator('.board-tile .board-mirror .replayer-wrapper').count(), { timeout: 60000 }).toBe(2);
    expect(await b.evaluate(() => (window as any).__same), 'the tab was not reloaded').toBe(true);
    await b.waitForTimeout(10000);   // a lesson that has run for a while: every boy has been heard from
  };
  const cleared = async (why: string) => {
    // The lesson really is gone: no tab of this computer answers for it.
    const answers = await b.evaluate(async () => {
      const ws = (window as any).B3_APP_CONTEXT?.workspaceId || '', c = new BroadcastChannel('cp-teacher-tabs:' + ws + ':' + (new URL(location.href).searchParams.get('class') || ''));
      let n = 0; c.onmessage = e => { if (e.data?.t === 'owner') n += 1; }; c.postMessage({ t: 'probe', from: 'test-probe' });
      await new Promise(r => setTimeout(r, 1500)); c.close(); return n;
    });
    console.log('GONE', why, 'tabs of the teacher:', a.context().pages().map(p => p.url().replace(SITE, '')).join(' '), 'answering:', answers);
    expect(answers, why + ': no lesson is open').toBe(0);
    await b.waitForTimeout(why.includes('background') ? 65000 : 23500);   // (the first one over a minute: this morning's tiles said how many minutes)
    const list = await b.evaluate(() => Array.from((window as any).ClassPointerBridge.presence().values()).map((m: any) => Date.now() - m.lastPing));
    console.log('GONE', why, 'last sign of each boy, ms ago:', JSON.stringify(list));
    const view = (await b.locator('#boardsView').innerText()).replace(/\s+/g, ' ');
    console.log('GONE', why, 'tiles:', JSON.stringify(await tags()), 'page says:', view.slice(0, 420));
    await shot(b, why.replace(/\W+/g, '-') + '-what-the-teacher-sees');
    expect.soft(await tags(), why + ': no tile of the old lesson is left').toEqual([]);
    expect.soft(view, why + ': the page says the lesson is gone').toContain('Your lesson is not open');
    expect.soft(view, why + ': nobody is called connected').not.toMatch(/[1-9]\d* of \d+ connected|Everyone is connected/);
  };
  await allLive('before');
  await shot(b, 'live-before');

  // ---- 1. The lesson ends while this tab is in the background ----
  await b.evaluate(() => (window as any).__setBackground(true));
  await a.waitForTimeout(20000);
  await a.goto('about:blank');
  await a.waitForTimeout(3000);
  await b.evaluate(() => (window as any).__setBackground(false));
  await cleared('lesson ended in the background');
  await teach(a);
  await allLive('next lesson, after an ended one');
  await shot(b, 'live-again-by-itself');

  // ---- 2. The lesson tab crashes: nothing at all is said ----
  // (headless Chrome has no chrome://crash page to open; the browser's own command does it)
  const cdp = await a.context().newCDPSession(a);
  await Promise.race([cdp.send('Page.crash').catch(() => undefined), b.waitForTimeout(3000)]);
  await cleared('lesson tab crashed');
  a = await b.context().newPage();
  await teach(a);
  await allLive('next lesson, after a crash');
  await shot(b, 'live-again-after-a-crash');
});
